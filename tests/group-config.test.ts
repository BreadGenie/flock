import {test} from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../packages/server/src/index.js';
import {nodeControl} from './fixtures/node-control.js';
await nodeControl(import.meta.url);

test('production room capacity refuses invalid deployment configuration before opening resources',async()=>{
 const old=process.env.JETBRIDGE_ROOM_PARTICIPANT_LIMIT;
 try {for(const value of ['','1','1001','2.5','no','Infinity']){
  process.env.JETBRIDGE_ROOM_PARTICIPANT_LIMIT=value;
  await assert.rejects(start(),/participantLimit must be an integer from 2 to 1000/);
 }}finally{if(old===undefined)delete process.env.JETBRIDGE_ROOM_PARTICIPANT_LIMIT;else process.env.JETBRIDGE_ROOM_PARTICIPANT_LIMIT=old;}
});

test('production configuration accepts a room participant limit of 1,000',async(t)=>{
 const old=process.env.JETBRIDGE_ROOM_PARTICIPANT_LIMIT;
 process.env.JETBRIDGE_ROOM_PARTICIPANT_LIMIT='1000';
 t.after(()=>{
  if(old===undefined)delete process.env.JETBRIDGE_ROOM_PARTICIPANT_LIMIT;
  else process.env.JETBRIDGE_ROOM_PARTICIPANT_LIMIT=old;
 });
 const app=await start({port:0,rtcPort:50173});
 await app.close();
});
