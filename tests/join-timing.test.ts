import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WebSocket} from 'ws';
import {start} from '../packages/server/src/index.js';
test('test-profile join correlates queue, consume and activate timings; production omits them',async()=>{
 for(const measured of [true,false]){
  const app=await start({port:7866,rtcPort:50116,...(measured?{testParticipantLimit:3}:{})});
  let ws:WebSocket|undefined;
  try{
   const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
   const grant=await(await fetch('http://127.0.0.1:7866/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({room:'timing-'+crypto.randomUUID(),subject:'timing'})})).json();
   ws=new WebSocket('ws://127.0.0.1:7866/signal');await new Promise(r=>ws!.once('open',r));
   const reply=new Promise<any>(r=>ws!.on('message',raw=>{const m=JSON.parse(String(raw));if(m.id===1)r(m)}));
   ws.send(JSON.stringify({id:1,method:'join',data:grant}));const message=await reply;assert.ok(message.result,JSON.stringify(message));
   const timing=message.result.scaleTiming;
   if(measured){assert.ok(timing.queueMs>=0);for(const stage of ['consume','activate']){assert.ok(timing[stage].elapsedMs>=0);assert.match(timing[stage].serverTiming,/project_lock;dur=/)}}else assert.equal(timing,undefined);
  }finally{ws?.terminate();await app.close()}
 }
});
