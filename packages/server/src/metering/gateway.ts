import { repoRoot } from '../paths.js';
import { randomUUID } from 'node:crypto';
import { readFileSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { resolve } from 'node:path';
import type { types } from 'mediasoup';
import { Spool } from './spool.js';
import { ConnectionDuration } from './duration.js';
import { ProcessingMeter } from './processing.js';
import { PathCounter } from './counters.js';

type Binding={project:string;connection:string;execution_generation:string;jti:string;exp:number};
type Tracked={t:types.WebRtcTransport;b:Binding;c:PathCounter;relayEstimate?:PathCounter;epoch:number;start:string;period:string;connectedAt?:number;milliseconds:bigint};
const expiry=(b:Binding)=>new Date(b.exp*1000).toISOString().replace('T',' ').slice(0,19);
const utc=()=>new Date().toISOString().replace('T',' ').slice(0,-1);
// Local synthetic profile: IPv4 UDP SFU 50000, dedicated TURN relay range.
export function metering(store:{call:(method:string,body:any,observe?:(timing:{elapsedMs:number;serverTiming:string|null})=>void)=>Promise<any>},instance:string,options:{turnLog?:string}={}) {
 const source=process.env.JETBRIDGE_TURN_OCTET_SOURCE??'native';
 if(source!=='native'&&source!=='sfu-estimate')throw Error('Invalid JETBRIDGE_TURN_OCTET_SOURCE');
 const dir=process.env.JETBRIDGE_DATA_DIR??resolve(repoRoot,'.dev/data');
 const maxCursors=Number(process.env.JETBRIDGE_METERING_MAX_CURSORS??100000);
 if(!Number.isSafeInteger(maxCursors)||maxCursors<1||maxCursors>10000000)throw Error('Invalid JETBRIDGE_METERING_MAX_CURSORS');
 const spool=new Spool(resolve(dir,`metering-${instance}.sqlite`),100000,{maxCursors});
 try{spool.recover();}catch(error){spool.close();throw error;}
 const tracked=new Map<string,Tracked>(), bindings=new Map<string,Binding>();
 const relay=new Map<string,{b:Binding;generation:string;expires:number;total:bigint;raw:bigint;start:string;period:string;dirty:boolean}>();
 const durations=new Map<string,{counter:ConnectionDuration;jti:string}>();
 const promptUntil=new Map<string,number>();
 let closing=false;
 let controlTiming:{elapsedMs:number;serverTiming:string|null}|undefined;
 const send=(checkpoints:any[])=>store.call('usage-checkpoints',{checkpoints},timing=>{controlTiming=timing;});
 const boot=randomUUID(); let flight:Promise<void>|undefined,delivery:Promise<void>|undefined; let offset=0,inode=0,partial='';
 const processing=new ProcessingMeter(spool,boot);
 const log=options.turnLog??resolve(repoRoot,'.dev/turn.log');
 const config=readFileSync(resolve(repoRoot,'.dev/turnserver.conf'),'utf8');
 const minPort=Number(config.match(/^min-port=(\d+)/m)?.[1]??50200);
 const maxPort=Number(config.match(/^max-port=(\d+)/m)?.[1]??50400);
 const relayIp=config.match(/^relay-ip=(.+)$/m)?.[1].trim()??'127.0.0.1';
 function finishRelayEstimate(id:string,r:Tracked) {
  if(r.relayEstimate?.total)spool.finish('sfu-relay-'+id+'-'+r.period);
 }
 function logs() {
  try {
   const stat=statSync(log);
   if(stat.ino!==inode || stat.size<offset){offset=0;partial='';inode=stat.ino;}
   const fd=openSync(log,'r');
   const bytes=Buffer.alloc(Math.min(stat.size-offset,4*1024*1024));
   try {offset+=readSync(fd,bytes,0,bytes.length,offset);} finally {closeSync(fd);}
   const lines=(partial+bytes.toString()).split('\n');partial=lines.pop()!;
   for(const line of lines) {
    const m=line.match(/JETBRIDGE_METER generation=(\w+) allocation=(\d+) username=(\S+) relay=(\S+) cumulative=(\d+)/);
    if(!m)continue;
    const b=bindings.get(m[3].split(':').at(-1)!);
    if(!b)continue; // credential labels never select project/session scope
    const key=m[1]+':'+m[2];
    const old=relay.get(key);
    const expires=Number(m[3].match(/^([0-9]+):/)?.[1]);
    if(!Number.isSafeInteger(expires)||expires<=0)continue;
    if(old&&(old.expires!==expires||old.b.jti!==b.jti||old.b.connection!==b.connection||old.b.project!==b.project||old.b.execution_generation!==b.execution_generation))continue;
    const ownsTuple=[...tracked.values()].some(r=>r.b.connection===b.connection && r.t.dtlsState==='connected' && r.t.iceSelectedTuple && `${r.t.iceSelectedTuple.remoteIp}:${r.t.iceSelectedTuple.remotePort}`===m[4]);
    if(!old && (!ownsTuple || Math.min(expires,b.exp)*1000<=Date.now()))continue; // pre-establishment and speculative allocations excluded
    const raw=BigInt(m[5]);
    if(old && raw<old.raw)continue; // conflicting/reset native observation is never charged
    relay.set(key,{b,generation:m[1],expires,raw,total:old?old.total+raw-old.raw:0n,start:old?.start??utc(),period:old?.period??utc().slice(0,7),dirty:true});
   }
  } catch(e:any) {if(e.code!=='ENOENT')throw e;}
 }
 async function tick(force=false) {
  if(flight){await flight;if(force)return tick(true);return;}
  flight=sample(force);
  try {await flight;} finally {flight=undefined;}
 }
 async function sample(force=false) {
  try {
   if(force)spool.checkpoint();
   try{processing.checkpoint(force||closing);}catch(error){console.error('Caption metering pending:',(error as Error).message);}
   if(source==='native')logs();
   const samples:Record<string,unknown>[]=[],sampledRelays=new Set<string>(),finishingRelays=new Set<string>();
   const end=utc();
   for(const [id,r] of relay) {
    // The native allocation's authenticated username deadline is immutable;
    // extending the connection grant does not extend this old allocation.
    const relayEnd=new Date(Math.min(Date.now(),r.expires*1000,r.b.exp*1000)).toISOString().replace('T',' ').slice(0,-1);
    if(r.expires*1000<=Date.now()){
     finishingRelays.add(id);
     // A delayed final log can still prove a same-period prefix. An ambiguous
     // month-crossing delta remains waived, as on ordinary month rotation.
     if(r.dirty && relayEnd>=r.start && relayEnd.slice(0,7)===r.period){
      samples.push({...r.b,source_id:'allocation-'+id+'-'+r.period,boot_id:r.generation,leg_type:'turn',cumulative:r.total.toString(),window_start:r.start,window_end:relayEnd});
      sampledRelays.add(id);
     }
     continue;
    }
    if(!r.dirty)continue;
    // No authorized interval exists when an attachment first appears after expiry.
    // Do not invent an earlier start or move expiry to manufacture billable time.
    if(expiry(r.b)<r.start)continue;
    if(r.period!==end.slice(0,7)){
     spool.finish('allocation-'+id+'-'+r.period);r.total=0n;r.start=end;r.period=end.slice(0,7);
    }
    if(relayEnd<r.start)continue;
    samples.push({...r.b,source_id:'allocation-'+id+'-'+r.period,boot_id:r.generation,leg_type:'turn',cumulative:r.total.toString(),window_start:r.start,window_end:relayEnd});
    sampledRelays.add(id);
   }
   for(const [id,r] of tracked) {
    if(r.t.closed){
     finishRelayEstimate(id,r);
     spool.finish(id+'-duration-'+r.period);spool.finish(id+'-'+r.period);tracked.delete(id);
     const source='connection-'+r.b.connection+'-duration-'+r.period;
     if(![...tracked.values()].some(t=>t.b.connection===r.b.connection&&t.period===r.period)){
      spool.finish(source);durations.get(source)?.counter.rotateGeneration();
     }
     continue;
    }
    if(r.period!==end.slice(0,7)){
     finishRelayEstimate(id,r);
     if(r.relayEstimate)r.relayEstimate=new PathCounter('turn');
     const source='connection-'+r.b.connection+'-duration-'+r.period;spool.finish(source);durations.delete(source);
     spool.finish(id+'-duration-'+r.period);spool.finish(id+'-'+r.period);r.connectedAt=undefined;r.milliseconds=0n;r.c=new PathCounter();r.start=end;r.period=end.slice(0,7);
    }
    const epoch=r.epoch;
    const stats=(await r.t.getStats())[0];
    if(!Number.isSafeInteger(stats.bytesSent)){finishRelayEstimate(id,r);spool.finish(id+'-'+r.period);tracked.delete(id);continue;}
    const now=Date.now();
    const connected=r.t.dtlsState==='connected' && ['connected','completed'].includes(r.t.iceState) && !!r.t.iceSelectedTuple;
    const previous=r.connectedAt;r.connectedAt=connected?now:undefined;
    if(!connected || expiry(r.b)<r.start || end<r.start){
     r.relayEstimate?.observe('unknown',String(stats.bytesSent),epoch);
     continue;
    }
    // Require consecutive native connectivity observations. A stalled sampler
    // cannot turn an unobserved gap into duration; ICE consent bounds liveness.
    if(previous!==undefined && now>previous && now-previous<=1000 && previous<r.b.exp*1000){
     const stop=Math.min(now,r.b.exp*1000);
     r.milliseconds+=BigInt(stop-previous);
     samples.push({...r.b,source_id:id+'-duration-'+r.period,boot_id:boot,leg_type:'duration',cumulative:r.milliseconds.toString(),window_start:new Date(previous).toISOString().replace('T',' ').slice(0,-1),window_end:new Date(stop).toISOString().replace('T',' ').slice(0,-1)});
    }
    const tuple=r.t.iceSelectedTuple!;
    // Dedicated local relay ports are excluded from SFU billing even before
    // the first allocation log arrives. Unknown paths are never double charged.
    const path=tuple.remotePort===undefined || (tuple.remotePort>=minPort&&tuple.remotePort<=maxPort)?'turn':'direct';
    r.c.observe(path,String(stats.bytesSent),epoch===r.epoch?epoch:-1);
    samples.push({...r.b,source_id:id+'-'+r.period,boot_id:boot,leg_type:'direct',cumulative:r.c.total.toString(),window_start:r.start,window_end:end<expiry(r.b)?end:expiry(r.b)});
    // Synthetic estimate of SFU output to a known relay tuple. This does not
    // establish that coturn delivered the inner datagrams to the participant.
    if(r.relayEstimate){
     const eligible=tuple.protocol==='udp' && tuple.remoteIp===relayIp
      && tuple.remotePort!==undefined && epoch===r.epoch && now<r.b.exp*1000;
     const delta=r.relayEstimate.observe(eligible?path:'unknown',String(stats.bytesSent),epoch);
     if(delta) samples.push({...r.b,source_id:'sfu-relay-'+id+'-'+r.period,boot_id:boot,leg_type:'turn',cumulative:r.relayEstimate.total.toString(),window_start:r.start,window_end:end});
    }
   }
   // Union the two native transports before checkpointing. This is the same
   // Participant Connection interval union used by control, with no new time.
   const checkpoints=samples.filter(s=>s.leg_type!=='duration');
   const connectionWindows=new Map<string,number>();
   const intervals=samples.filter(s=>s.leg_type==='duration').sort((a,b)=>Date.parse(String(a.window_start))-Date.parse(String(b.window_start)));
   for(const sample of intervals){
    const source='connection-'+sample.connection+'-duration-'+String(sample.window_end).slice(0,7);
    const entry=durations.get(source)??{counter:new ConnectionDuration(),jti:String(sample.jti)};durations.set(source,entry);
    const prior=entry.counter;
    const observed=prior.observe(Date.parse(String(sample.window_start)+'Z'),Date.parse(String(sample.window_end)+'Z'));
    if(!observed)continue;
    const checkpoint={...sample,source_id:source,boot_id:prior.boot,cumulative:observed.cumulative,window_start:new Date(observed.start).toISOString().replace('T',' ').slice(0,-1)};
    const index=connectionWindows.get(source),previous=index===undefined?undefined:checkpoints[index];
    // One connection observation per sampling pass. Only contiguous union
    // intervals combine; an unobserved gap remains a separate checkpoint.
    if(previous&&previous.window_end===checkpoint.window_start)checkpoints[index!]={...checkpoint,window_start:previous.window_start};
    else{connectionWindows.set(source,checkpoints.length);checkpoints.push(checkpoint);}
   }
   for(const [source,entry] of durations){
    const binding=bindings.get(entry.jti);
    if(!source.endsWith('-duration-'+end.slice(0,7)) || !binding || (binding.exp*1000<Date.now() && ![...tracked.values()].some(r=>r.b.connection===binding.connection))){spool.finish(source);durations.delete(source);}
   }
   for(const [connection,until] of promptUntil)if(until<Date.now())promptUntil.delete(connection);
   spool.observeMany(checkpoints,closing||force,new Set(promptUntil.keys()));
   for(const id of sampledRelays)relay.get(id)!.dirty=false;
   for(const id of finishingRelays){
    const r=relay.get(id)!;
    spool.finish('allocation-'+id+'-'+r.period);
    relay.delete(id);
   }

  } catch(e) {console.error('Metering pending:',(e as Error).message);}

 }
 function deliver() {
  if(delivery)return delivery;
  delivery=spool.flushBatch(send,128,()=>!closing)
   .then(()=>spool.retire(sources=>store.call('usage-retirement',{sources})))
   .catch(e=>{console.error('Metering delivery pending:',(e as Error).message);})
   .finally(()=>{delivery=undefined;});
  return delivery;
 }
 function checkpoint(){
  if(closing)return;
  try{spool.checkpoint();void deliver();}catch(error){console.error('Metering pending:',(error as Error).message);}
 }
 // Upload latency must never hold the native observation cadence hostage.
 const timer=setInterval(()=>{void tick();void deliver();},500);
 return {
  checkpoint,
  processing,
  completeProcessing:(sample:Record<string,unknown>)=>spool.complete(sample),
  mediaActive(connection:string){promptUntil.set(connection,Date.now()+5000);},
  health:()=>({...spool.health(),controlTiming}),
  track(t:types.WebRtcTransport,b:Binding){
   bindings.set(b.jti,b);
   const row={t,b,c:new PathCounter(),relayEstimate:source==='sfu-estimate'?new PathCounter('turn'):undefined,epoch:0,start:utc(),period:utc().slice(0,7),connectedAt:undefined as number|undefined,milliseconds:0n};tracked.set(t.id,row);
   t.on('iceselectedtuplechange',()=>{row.epoch++;checkpoint();});
   t.on('icestatechange',checkpoint);
   t.on('dtlsstatechange',checkpoint);
   t.observer?.once('close',checkpoint);
  },
  renew(connection:string,exp:number,jti?:string){
   for(const r of tracked.values())if(r.b.connection===connection){
    r.b.exp=exp;
    // A preserved transport keeps its checkpoint identity. Fresh TURN
    // allocations authenticate with the new grant and need their own alias.
    if(jti)bindings.set(jti,{...r.b,jti});
   }
   for(const b of bindings.values())if(b.connection===connection)b.exp=exp;
  },
  async close(){closing=true;clearInterval(timer);try{await tick();await delivery;for(const [id,r] of tracked){finishRelayEstimate(id,r);spool.finish(id+'-duration-'+r.period);spool.finish(id+'-'+r.period);}for(const source of durations.keys())spool.finish(source);for(const [id,r] of relay)spool.finish('allocation-'+id+'-'+r.period);let passes=0;await spool.flushBatch(send,128,()=>passes++===0).catch(()=>{});}finally{spool.close();}},
 };
}
