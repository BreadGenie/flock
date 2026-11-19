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
  const other=await source.produce({kind:'audio',rtpParameters:{codecs:[{mimeType:'audio/opus',payloadType:111,clockRate:48000,channels:2}],encodings:[{ssrc:23456}]}});
  const neighbour=await endpoint.consume({producerId:other.id,rtpCapabilities:router.rtpCapabilities,paused:true});
  await pipeStreamDeadlines(endpoint,neighbour.id,bootMs()+5000,bootMs()+5000,bootMs()+5000);
  await pipeStreamDeadlines(endpoint,consumer.id,bootMs()+200,bootMs()+5000,bootMs()+5000);
  await new Promise(r=>setTimeout(r,300));
  await assert.rejects(pipeStreamDeadlines(endpoint,consumer.id,bootMs()+5000,bootMs()+5000,bootMs()+5000),/jetbridge_deadline_expired/);
  assert.equal(consumer.closed,true,"The gateway closes the individual expired Consumer");
  assert.equal(neighbour.closed,false,"The live Consumer on the same transport remains available");
  assert.equal(endpoint.closed,false, "The live receiving transport remains available");
 }finally{worker.close();}
});
test('loss of the supervisor closes its Worker and prevents further registration',async()=>{
 const {readFileSync}=await import('node:fs');
 const {once}=await import('node:events');
 const worker=await createAuthorityWorker();
 try{
  const children=readFileSync(`/proc/self/task/${process.pid}/children`,'utf8').trim().split(/\s+/).filter(Boolean);
  const supervisor=children.map(Number).find(pid=>{
   try{return readFileSync(`/proc/${pid}/cmdline`,'utf8').includes('mediasoup-deadline-watchdog.py');}
   catch{return false;}
  });
  assert.ok(supervisor,'a separate authority supervisor must be running');
  const closed=once(worker,'subprocessclose');
  process.kill(supervisor,'SIGKILL');
  await closed;
  assert.equal(worker.closed,true);
  await assert.rejects(worker.createRouter(),/closed/i);
 }finally{worker.close();}
});

test('a supervisor scheduling delay preserves a Worker when the gateway kept sending heartbeats', {timeout:10000}, async()=>{
 const {readFileSync}=await import('node:fs');
 const children=()=>readFileSync(`/proc/self/task/${process.pid}/children`,'utf8').trim().split(/\s+/).filter(Boolean).map(Number);
 const existing=new Set(children());
 const worker=await createAuthorityWorker();
 let paused:number|undefined;
 try{
  const router=await worker.createRouter();
  const transport=await router.createDirectTransport();
  await deadlines(transport,bootMs()+3000,bootMs()+3000);
  const supervisor=children().find(pid=>!existing.has(pid)&&readFileSync(`/proc/${pid}/cmdline`,'utf8').includes('mediasoup-deadline-watchdog.py'));
  assert.ok(supervisor);
  process.kill(supervisor,'SIGSTOP');paused=supervisor;
  await new Promise(r=>setTimeout(r,225));
  process.kill(supervisor,'SIGCONT');paused=undefined;
  await new Promise(r=>setTimeout(r,125));
  assert.equal(transport.closed,false);
  await worker.dump();
 }finally{
  if(paused)process.kill(paused,'SIGCONT');
  worker.close();
 }
});
