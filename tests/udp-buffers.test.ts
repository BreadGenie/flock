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
