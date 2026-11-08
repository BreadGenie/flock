import {nodeControl} from './fixtures/node-control.js';
const fixture=await nodeControl(import.meta.url);
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as mediasoup from 'mediasoup';
import {bootMs,deadlines,verifyNative} from '../packages/server/src/authority/native.js';
test('native deadline cannot be revived by a delayed channel renewal',async()=>{
 verifyNative(); const worker=await mediasoup.createWorker();
 try {
  const router=await worker.createRouter();
  const t=await router.createWebRtcTransport({listenInfos:[{protocol:'udp',ip:'127.0.0.1'}]});
  await deadlines(t,bootMs()+200,bootMs()+1000);
  await new Promise(r=>setTimeout(r,300));
  await assert.rejects(deadlines(t,bootMs()+1000,bootMs()+1000),/jetbridge_deadline_expired/);
 }finally{worker.close();}
});
test('native verification and gateway startup are independent of cwd',async()=>{
 const {spawn}=await import('node:child_process');
 const entry=new URL('../packages/server/dist/index.js',import.meta.url);
 const child=spawn(process.execPath,[entry.pathname,'--fixture-ports'],{cwd:'/var/tmp',env:{...process.env,SERVER_PORT:'7894',RTC_PORT:'50096'},stdio:['ignore','pipe','pipe']});
 try {
  await new Promise<void>((resolve,reject)=>{
   let error='';child.stderr.on('data',s=>error+=s);
   child.stdout.on('data',s=>{if(s.toString().includes('signaling ready'))resolve();});
   child.once('exit',()=>reject(new Error(error)));
  });
 } finally {if(child.exitCode===null){const exited=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await exited;}}
});
test('dedicated deadline request is independent of bitrate configuration',async()=>{
 const {createRequire}=await import('node:module');const require=createRequire(import.meta.url);
 const {dirname,resolve}=await import('node:path');const lib=dirname(require.resolve('mediasoup'));
 const fbs=require(resolve(lib,'fbs/request.js'));
 const {SetDeadlinesRequest}=require(resolve(lib,'fbs/transport/set-deadlines-request.js'));
 const worker=await mediasoup.createWorker();
 try {
  const router=await worker.createRouter();
  const t:any=await router.createWebRtcTransport({listenInfos:[{protocol:'udp',ip:'127.0.0.1'}]});
  const b=t.channel.bufferBuilder;
  const offset=SetDeadlinesRequest.createSetDeadlinesRequest(b,BigInt(bootMs()+1000),BigInt(bootMs()+1000),0n,0);
  await t.channel.request(fbs.Method.TRANSPORT_SET_DEADLINES,fbs.Body.Transport_SetDeadlinesRequest,offset,t.id);
  await t.setMaxIncomingBitrate(100000);
  await assert.rejects(deadlines(t,bootMs()-1,bootMs()+1000),/jetbridge_deadline_expired/);
 } finally {worker.close();}
});

test('endpoint Consumer origin bounds are terminal independently of its live receiving transport',async()=>{
 const {pipeStreamDeadlines}=await import('../packages/server/src/authority/native.js');
 const worker=await mediasoup.createWorker();
 try{
  const router=await worker.createRouter({mediaCodecs:[{kind:'audio',mimeType:'audio/opus',clockRate:48000,channels:2}]});
  const source=await router.createDirectTransport();
  const producer=await source.produce({kind:'audio',rtpParameters:{codecs:[{mimeType:'audio/opus',payloadType:111,clockRate:48000,channels:2}],encodings:[{ssrc:12345}]}});
  const endpoint=await router.createWebRtcTransport({listenInfos:[{protocol:'udp',ip:'127.0.0.1'}]});
  await deadlines(endpoint,bootMs()+5000,bootMs()+5000);
  const consumer=await endpoint.consume({producerId:producer.id,rtpCapabilities:router.rtpCapabilities,paused:true});
  await pipeStreamDeadlines(endpoint,consumer.id,bootMs()+200,bootMs()+5000,bootMs()+5000);
  await new Promise(r=>setTimeout(r,300));
  await assert.rejects(pipeStreamDeadlines(endpoint,consumer.id,bootMs()+5000,bootMs()+5000,bootMs()+5000),/jetbridge_deadline_expired/);
 }finally{worker.close();}
});
