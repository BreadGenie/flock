import type {types} from 'mediasoup';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSocket} from 'node:dgram';
export type PcmFrame={pcm:Buffer;sample:number;rate:24000};
type Sink={write:(frame:PcmFrame)=>Promise<void>|void;failed:()=>void;queue:PcmFrame[];bytes:number;busy:boolean;active:boolean};
/** One decode per Producer. Each subscriber owns a bounded queue; a slow sink
 * detaches visibly without blocking decode or other sinks. Sample positions are
 * relative to this tap, independent of recognition-response arrival time. */
export class AudioTap {
 private static active=0;
 readonly startedAt=performance.timeOrigin+performance.now();
 private transport?:types.PlainTransport;
 private decoder?:ChildProcess;
 private directory?:string;
 private sinks=new Set<Sink>();
 private stopped=false;
 private released=false;
 private sample=0;
 private tail=Buffer.alloc(0);
 private finish!:()=>void;
 readonly done=new Promise<void>(resolve=>{this.finish=resolve;});
 private constructor(private failure:()=>void){}
 static async open(router:types.Router,producer:types.Producer,failure:()=>void,signal?:AbortSignal){
  if(AudioTap.active>=32)throw Error('Audio tap capacity reached');
  const tap=new AudioTap(failure);AudioTap.active++;
  let cancelled=false,initialized=false;
  const stop=()=>{cancelled=true;if(initialized)void tap.close();};
  producer.observer.once('close',stop);
  signal?.addEventListener('abort',stop,{once:true});
  void tap.done.then(()=>{producer.observer.off('close',stop);signal?.removeEventListener('abort',stop);});
  const check=()=>{if(cancelled||tap.stopped||producer.closed||signal?.aborted)throw Error('Audio tap cancelled');};
  try{
   check();
   const transport=await router.createPlainTransport({listenInfo:{protocol:'udp',ip:'127.0.0.1'},rtcpMux:true,comedia:false});tap.transport=transport;check();
   const consumer=await transport.consume({producerId:producer.id,paused:true,rtpCapabilities:{codecs:[{kind:'audio',mimeType:'audio/opus',preferredPayloadType:111,clockRate:48000,channels:2,parameters:{},rtcpFeedback:[]}]}});check();
   consumer.once('producerclose',stop);
   const socket=createSocket('udp4');
   const port=await new Promise<number>((resolve,reject)=>{socket.once('error',reject);socket.bind(0,'127.0.0.1',()=>{const port=socket.address().port;socket.close(()=>resolve(port));});});check();
   tap.directory=await mkdtemp(join(tmpdir(),'jetbridge-audio-'));check();
   const sdp=join(tap.directory,'input.sdp'),pt=consumer.rtpParameters.codecs[0].payloadType;
   await writeFile(sdp,`v=0\no=- 0 0 IN IP4 127.0.0.1\ns=audio\nc=IN IP4 127.0.0.1\nt=0 0\nm=audio ${port} RTP/AVP ${pt}\na=rtpmap:${pt} opus/48000/2\n`);check();
   const child=tap.decoder=spawn(process.env.FFMPEG_PATH??'ffmpeg',['-nostdin','-loglevel','error','-protocol_whitelist','file,udp,rtp','-listen_timeout','-1','-i',sdp,'-f','s16le','-ar','24000','-ac','1','pipe:1'],{stdio:['ignore','pipe','ignore']});
   child.once('error',()=>{if(!tap.stopped){failure();void tap.close();}});
   child.once('exit',()=>{if(!tap.stopped){failure();void tap.close();}});
   child.stdout!.on('data',(chunk:Buffer)=>tap.decoded(chunk));
   await transport.connect({ip:'127.0.0.1',port});check();await consumer.resume();check();initialized=true;return tap;
  }catch(error){await tap.close();throw error;}
 }
 subscribe(write:Sink['write'],failed:()=>void){
  if(this.stopped)throw Error('Audio tap closed');
  const sink:Sink={write,failed,queue:[],bytes:0,busy:false,active:true};this.sinks.add(sink);
  return()=>{sink.active=false;sink.queue=[];sink.bytes=0;this.sinks.delete(sink);};
 }
 private decoded(chunk:Buffer){
  if(this.stopped)return;
  this.tail=Buffer.concat([this.tail,chunk]);
  while(this.tail.length>=4800){
   const frame={pcm:Buffer.from(this.tail.subarray(0,4800)),sample:this.sample,rate:24000 as const};this.sample+=2400;this.tail=this.tail.subarray(4800);
   for(const sink of this.sinks){
    if(sink.bytes+4800>96000){sink.active=false;sink.queue=[];sink.bytes=0;this.sinks.delete(sink);sink.failed();continue;}
    sink.queue.push(frame);sink.bytes+=4800;void this.drain(sink);
   }
  }
 }
 private async drain(sink:Sink){
  if(sink.busy)return;sink.busy=true;
  try{while(sink.active&&sink.queue.length){const frame=sink.queue.shift()!;await sink.write(frame);sink.bytes-=frame.pcm.length;}}
  catch{sink.active=false;this.sinks.delete(sink);sink.queue=[];sink.failed();}
  finally{sink.busy=false;}
 }
 async close(){
  if(this.stopped)return this.done;
  this.stopped=true;this.transport?.close();
  for(const sink of this.sinks){sink.active=false;sink.queue=[];}this.sinks.clear();this.tail=Buffer.alloc(0);
  const child=this.decoder;
  if(child&&child.exitCode===null&&child.signalCode===null){await new Promise<void>(resolve=>{const kill=setTimeout(()=>child.kill('SIGKILL'),1000);child.once('close',()=>{clearTimeout(kill);resolve();});child.kill('SIGTERM');});}
  if(this.directory)await rm(this.directory,{recursive:true,force:true});
  if(!this.released){this.released=true;AudioTap.active--;}
  this.finish();
 }
}
