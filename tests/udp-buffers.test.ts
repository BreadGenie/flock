import {nodeControl} from './fixtures/node-control.js';
const fixture=await nodeControl(import.meta.url);
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../packages/server/src/index.js';
test('gateway health reports requested and actual owned UDP socket buffers',async()=>{
 const app=await start({port:0,rtcPort:50104});
 const address=app.server.address();assert.ok(address&&typeof address!=='string');
 try{const health=await (await fetch(`http://127.0.0.1:${address.port}/health`)).json();assert.equal(health.udp.requestedReceive,8388608);assert.equal(health.udp.requestedSend,8388608);assert.ok(health.udp.receive>212992);assert.ok(health.udp.send>212992);assert.equal(typeof health.udp.drops,'number');}finally{await app.close();}
});

test('invalid UDP buffer configuration rejects before allocating a listener',async()=>{
 const previous=process.env.RTC_RECV_BUFFER_SIZE;
 try{for(const value of ['NaN','-1','1.2','0','999999999999']){process.env.RTC_RECV_BUFFER_SIZE=value;await assert.rejects(()=>start({port:7897,rtcPort:50104}),/integer bytes/);}}
 finally{if(previous===undefined)delete process.env.RTC_RECV_BUFFER_SIZE;else process.env.RTC_RECV_BUFFER_SIZE=previous;}
});

test('startup enforces effective Linux UDP buffer grants and rolls back the listeners',async()=>{
 const settings={
  RTC_RECV_BUFFER_SIZE:'1073741824',RTC_SEND_BUFFER_SIZE:'1073741824',
  RTC_UDP_BUFFER_POLICY:'require',
 };
 const previous=Object.fromEntries(Object.keys(settings).map(key=>[key,process.env[key]]));
 Object.assign(process.env,settings);
 try{
  await assert.rejects(async()=>{const unexpected=await start({port:0,rtcPort:50104,workerCount:2});await unexpected.close();},/UDP buffer minimum.*50104/);
  process.env.RTC_UDP_BUFFER_POLICY='warn';
  const app=await start({port:0,rtcPort:50104,workerCount:2});
  try{
   const address=app.server.address();assert.ok(address&&typeof address!=='string');
   const health=await(await fetch(`http://127.0.0.1:${address.port}/health`)).json();
   for(const socket of [health.udp,...health.workers.map((worker:any)=>worker.udp)]){
    assert.ok(socket.send>0&&socket.receive>0);
    assert.equal(socket.effectiveSend,socket.send/2);
    assert.equal(socket.effectiveReceive,socket.receive/2);
    assert.equal(socket.startup.meetsMinimum,false);
   }
  }finally{await app.close();}
 }finally{
  for(const [key,value] of Object.entries(previous)){
   if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
 }
});
