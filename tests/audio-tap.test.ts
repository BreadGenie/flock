import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as mediasoup from 'mediasoup';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const localDecoder=fileURLToPath(new URL('../.dev/captions/bin/ffmpeg',import.meta.url));
if(!process.env.FFMPEG_PATH&&existsSync(localDecoder))process.env.FFMPEG_PATH=localDecoder;
import {RtpTap} from '../packages/server/src/captions/rtp-tap.js';
import {AudioTap} from '../packages/live-speech/src/audio-tap.js';

async function open(router:mediasoup.types.Router,producer:mediasoup.types.Producer,failure:()=>void,signal?:AbortSignal){
 let decoder:AudioTap|undefined;
 const track=await RtpTap.open(router,producer,packet=>decoder?.packet(packet),signal);
 try{
  decoder=await AudioTap.open(track.payloadType,failure,signal);
  const tap=decoder;
  const done=track.done.then(()=>tap.close());
  await track.resume();
  return {subscribe:tap.subscribe.bind(tap),close:()=>{track.close();return done;},done};
 }catch(error){track.close();await decoder?.close();throw error;}
}
test('audio tap releases native transport and decoder on close and producer departure',async()=>{
 const worker=await mediasoup.createWorker();
 try{
  const router=await worker.createRouter({mediaCodecs:[{kind:'audio',mimeType:'audio/opus',clockRate:48000,channels:2}]});
  const input=await router.createDirectTransport();
  const producer=await input.produce({kind:'audio',rtpParameters:{codecs:[{mimeType:'audio/opus',payloadType:111,clockRate:48000,channels:2}],encodings:[{ssrc:1234}]}});
  const initial=(await router.dump()).transportIds.length;
  const tap=await open(router,producer,()=>{});
  assert.equal((await router.dump()).transportIds.length,initial+1);
  await tap.close();await tap.close();assert.equal((await router.dump()).transportIds.length,initial);
  const next=await open(router,producer,()=>{});producer.close();await next.done;assert.equal((await router.dump()).transportIds.length,initial);
 }finally{worker.close();}
});

test('one decoded speaker supplies sample-aligned PCM to two consumers and detaches a stalled consumer',async()=>{
 const {spawn}=await import('node:child_process'),{createSocket}=await import('node:dgram');
 const socket=createSocket('udp4');await new Promise<void>(r=>socket.bind(0,'127.0.0.1',r));
 const worker=await mediasoup.createWorker();let sender:ReturnType<typeof spawn>|undefined,tap:Awaited<ReturnType<typeof open>>|undefined;
 try{
  const router=await worker.createRouter({mediaCodecs:[{kind:'audio',mimeType:'audio/opus',clockRate:48000,channels:2}]});
  const input=await router.createDirectTransport();
  const producer=await input.produce({kind:'audio',rtpParameters:{codecs:[{mimeType:'audio/opus',payloadType:111,clockRate:48000,channels:2}],encodings:[{ssrc:1234}]}});
  socket.on('message',packet=>{if((packet[1]&127)===111)producer.send(packet);});
  tap=await open(router,producer,()=>assert.fail('unexpected decoder failure'));
  const a:number[]=[],b:number[]=[];let detached=false;
  tap.subscribe(frame=>{assert.equal(frame.pcm.length,4800);assert.equal(frame.rate,24000);a.push(frame.sample);},()=>assert.fail('fast sink detached'));
  tap.subscribe(frame=>{b.push(frame.sample);},()=>assert.fail('second fast sink detached'));
  tap.subscribe(()=>new Promise(()=>{}),()=>{detached=true;});
  sender=spawn(process.env.FFMPEG_PATH??'ffmpeg',['-nostdin','-loglevel','error','-re','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','4','-ac','2','-c:a','libopus','-payload_type','111','-ssrc','1234','-f','rtp',`rtp://127.0.0.1:${socket.address().port}`],{stdio:'ignore'});
  await new Promise<void>((resolve,reject)=>{sender!.once('error',reject);sender!.once('exit',code=>code===0?resolve():reject(Error('RTP generator failed')));});
  await new Promise(r=>setTimeout(r,300));
  assert.ok(a.length>=21,`decoded ${a.length} frames`);assert.deepEqual(a,b);assert.deepEqual(a.slice(0,3),[0,2400,4800]);assert.equal(detached,true);
 }finally{sender?.kill('SIGTERM');await tap?.close();socket.close();worker.close();}
});

test('cancelling native setup releases resources created after cancellation',async()=>{
 const worker=await mediasoup.createWorker();
 try{
  const router=await worker.createRouter({mediaCodecs:[{kind:'audio',mimeType:'audio/opus',clockRate:48000,channels:2}]}),input=await router.createDirectTransport();
  const producer=await input.produce({kind:'audio',rtpParameters:{codecs:[{mimeType:'audio/opus',payloadType:111,clockRate:48000,channels:2}],encodings:[{ssrc:9876}]}});
  const initial=(await router.dump()).transportIds.length,controller=new AbortController();
  const pending=open(router,producer,()=>{},controller.signal);controller.abort();
  await assert.rejects(pending,/cancelled/);assert.equal((await router.dump()).transportIds.length,initial);
 }finally{worker.close();}
});
