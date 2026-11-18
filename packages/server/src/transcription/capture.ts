import {randomUUID} from 'node:crypto';
import {AuthError} from '../auth.js';

export type CaptureState={
 capture:string;
 state:'capturing'|'stopped';
 started_ms:number;
 max_ms:number;
 reason?:string;
};
type Speaker={subject:string;displayName:string;connection?:string;generation?:string};
type Track={
 id:string;
 speaker:()=>Speaker|undefined;
 tap:(frame:(pcm:Buffer,firstPacket?:number)=>void,lost:()=>void,signal:AbortSignal,
  gap:(start:number,end:number)=>void)=>Promise<()=>void>;
};
type Options={
 call:(action:string,body:Record<string,unknown>)=>Promise<CaptureState>;
 changed:(state:CaptureState)=>void;
 names:()=>string[];
 sources:()=>Iterable<Track>;
};
type OpenTrack={
 abort:AbortController;
 speaker:Speaker;
 chunks:Buffer[];
 bytes:number;
 observed?:number;
 started?:boolean;
 next:number;
 tail:Promise<void>;
 pending:number;
 failed:boolean;
};
type Active={
 id:string;
 state?:CaptureState;
 started:number;
 tracks:Map<string,OpenTrack>;
 flushes:Set<Promise<void>>;
 heartbeat?:NodeJS.Timeout;
 cap?:NodeJS.Timeout;
 closing?:Promise<void>;
 touching:boolean;
};

const SEGMENT_BYTES=10*48_000;
const CAP_MS=14_400_000;

export class TranscriptionCapture {
 private active?:Active;
 state?:CaptureState;

 constructor(private options:Options){}

 async toggle(enabled:boolean,actor:{role?:string;encrypted?:boolean;title:string;authorized?:()=>boolean}){
  if(!['host','cohost'].includes(actor.role??'')||actor.authorized?.()===false)
   throw new AuthError('action_denied','Only hosts and cohosts can control transcription');
  if(!enabled){
   await this.stop('host_stop');
   return this.state;
  }
  if(actor.encrypted)throw new AuthError('capture_encrypted','Transcription is unavailable in encrypted sessions');
  if(this.active)throw new AuthError('capture_busy','Transcription capture is already active');
  const run:Active={id:randomUUID().replaceAll('-',''),started:performance.now(),tracks:new Map(),flushes:new Set(),touching:false};
  this.active=run;
  try{
   run.state=await this.call(run,'start',{title:actor.title,names:this.options.names()});
  }catch(error){
   if(this.active===run)this.active=undefined;
   // A lost response can still have committed admission. The ownership lease
   // closes it if this best-effort stop cannot reach control.
   void this.call(run,'stop',{reason:'source_interrupted'}).catch(()=>{});
   throw error;
  }
  if(this.active!==run||run.closing||actor.authorized?.()===false){
   if(this.active!==run||run.closing)await this.call(run,'stop',{reason:'source_interrupted'}).catch(()=>{});
   else await this.stop('source_interrupted');
   throw new AuthError('authority_expired','Capture start authority expired');
  }
  run.started=performance.now()-Math.max(0,Date.now()-run.state.started_ms);
  this.publish(run.state);
  run.heartbeat=setInterval(()=>this.tick(run),1000).unref();
  run.cap=setTimeout(()=>void this.stop('capture_cap'),Math.max(0,run.state.max_ms-(Date.now()-run.state.started_ms))).unref();
  this.reconcile();
  return this.state;
 }

 stop(reason:'host_stop'|'last_leave'|'session_ended'|'capture_cap'|'source_interrupted'){
  const run=this.active;
  if(!run)return Promise.resolve();
  if(run.closing)return run.closing;
  clearInterval(run.heartbeat);
  clearTimeout(run.cap);
  run.closing=(async()=>{
   for(const id of run.tracks.keys())this.detach(run,id);
   await Promise.allSettled(run.flushes);
   try{
    const state=await this.call(run,'stop',{reason});
    if(this.active===run&&run.state)this.publish(state);
   }catch{
    if(this.active===run&&run.state)this.publish({...run.state,state:'stopped',reason:'source_interrupted'});
   }finally{
    if(this.active===run)this.active=undefined;
   }
  })();
  return run.closing;
 }

 reconcile(){
  const run=this.active;
  if(!run?.state||run.closing)return;
  const ready=new Set<string>();
  for(const source of this.options.sources()){
   const speaker=source.speaker();
   if(!speaker)continue;
   ready.add(source.id);
   if(run.tracks.has(source.id))continue;
   const track:OpenTrack={abort:new AbortController(),speaker,chunks:[],bytes:0,next:this.offset(run),
    tail:Promise.resolve(),pending:0,failed:false};
   run.tracks.set(source.id,track);
   const lost=()=>{
    if(track.abort.signal.aborted||track.failed)return;
    track.failed=true;
    const at=this.offset(run);
    this.flush(run,track);
    this.enqueue(run,track,()=>this.gap(run,Math.min(track.next,at),at+100));
   };
   void source.tap((pcm,firstPacket)=>{
    if(!track.started){
     track.started=true;
     if(firstPacket!==undefined)track.next=Math.min(CAP_MS,Math.max(0,Math.floor(firstPacket-run.started)));
    }
    if(this.active!==run||run.closing||track.failed||!source.speaker())return;
    track.observed??=Date.now();
    track.chunks.push(pcm);
    track.bytes+=pcm.length;
    if(track.bytes>=SEGMENT_BYTES)this.flush(run,track);
   },lost,track.abort.signal,(start,end)=>{
    if(track.failed||track.pending>=2||track.abort.signal.aborted)return;
    this.enqueue(run,track,()=>this.gap(run,Math.max(0,Math.floor(start-run.started)),Math.ceil(end-run.started)));
   }).then(close=>{
    if(track.abort.signal.aborted)close();
    else track.abort.signal.addEventListener('abort',close,{once:true});
   },lost);
  }
  for(const id of run.tracks.keys())if(!ready.has(id))this.detach(run,id);
 }

 private tick(run:Active){
  this.reconcile();
  if(run.touching||run.closing)return;
  run.touching=true;
  void this.call(run,'touch',{names:this.options.names()}).then(state=>{
   if(this.active===run&&state.state==='stopped'&&!run.closing){
    this.publish(state);
    void this.stop('session_ended');
   }
  }).catch(()=>{}).finally(()=>{run.touching=false;});
 }

 private call(run:Active,action:string,body:Record<string,unknown>={}){
  return this.options.call(action,{...body,run:run.id});
 }

 private publish(state:CaptureState){
  if(this.state?.capture===state.capture&&this.state.state===state.state&&
     (this.state.reason===state.reason||!state.reason))return;
  this.state=state;
  this.options.changed(state);
 }

 private offset(run:Active){
  return Math.min(CAP_MS,Math.max(0,Math.floor(performance.now()-run.started)));
 }

 private detach(run:Active,id:string){
  const track=run.tracks.get(id);
  if(!track)return;
  run.tracks.delete(id);
  track.abort.abort();
  this.flush(run,track);
  if(track.failed)this.enqueue(run,track,()=>this.gap(run,track.next,this.offset(run)));
 }

 private enqueue(run:Active,track:OpenTrack,work:()=>Promise<unknown>){
  track.pending++;
  const task=track.tail=track.tail.then(work).then(()=>{},()=>{
   queueMicrotask(()=>void this.stop('source_interrupted'));
  }).finally(()=>{track.pending--;});
  run.flushes.add(task);
  void task.then(()=>run.flushes.delete(task));
 }

 private gap(run:Active,start:number,end:number){
  return this.call(run,'gap',{start_ms:Math.min(start,CAP_MS),end_ms:Math.min(end,CAP_MS)});
 }

 private flush(run:Active,track:OpenTrack){
  if(!track.bytes)return;
  const start=track.next;
  const length=Math.min(track.bytes,Math.max(0,CAP_MS-start)*48);
  const pcm=Buffer.concat(track.chunks,track.bytes).subarray(0,length);
  track.next+=pcm.length/48;
  track.chunks=[];
  track.bytes=0;
  if(!length)return;
  if(track.pending>=2){
   track.failed=true;
   this.enqueue(run,track,()=>this.gap(run,start,track.next));
   return;
  }
  const observed=track.observed;
  track.observed=undefined;
  const binding=track.speaker.connection&&{connection:track.speaker.connection,generation:track.speaker.generation,observed};
  const payload={binding,source:randomUUID().replaceAll('-',''),start_ms:start,pcm:pcm.toString('hex'),
   speaker_id:track.speaker.subject,speaker_name:track.speaker.displayName};
  this.enqueue(run,track,async()=>{
   let state:CaptureState;
   try{state=await this.call(run,'append',payload);}
   catch{state=await this.call(run,'append',payload);}
   if(state.state==='stopped'&&this.active===run&&!run.closing){
    this.publish(state);
    queueMicrotask(()=>void this.stop('source_interrupted'));
   }
  });
 }
}
