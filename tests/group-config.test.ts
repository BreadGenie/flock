import {test} from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../packages/server/src/index.js';
test('production room capacity refuses invalid deployment configuration before opening resources',async()=>{
 const old=process.env.JETBRIDGE_ROOM_PARTICIPANT_LIMIT;
 try {for(const value of ['','1','26','2.5','no','Infinity']){
  process.env.JETBRIDGE_ROOM_PARTICIPANT_LIMIT=value;
  await assert.rejects(start(),/participantLimit/);
 }}finally{if(old===undefined)delete process.env.JETBRIDGE_ROOM_PARTICIPANT_LIMIT;else process.env.JETBRIDGE_ROOM_PARTICIPANT_LIMIT=old;}
});
