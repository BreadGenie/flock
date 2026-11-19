import {nodeControl} from './fixtures/node-control.js';
const fixture=await nodeControl(import.meta.url);
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bootMs,deadlines,createAuthorityWorker} from '../packages/server/src/authority/native.js';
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
test('endpoint Consumer origin bounds are terminal independently of its live receiving transport',async()=>{
 const {pipeStreamDeadlines}=await import('../packages/server/src/authority/native.js');
 const worker=await createAuthorityWorker();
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
  assert.equal(endpoint.closed,false, "The live receiving transport remains available");
 }finally{worker.close();}
});
