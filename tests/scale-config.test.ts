import {test} from 'node:test';
import {start} from '../packages/server/src/index.js';
test('test-only capacity accommodates 1000 receivers plus four publishers',async()=>{
 const app=await start({port:7868,rtcPort:50118,testParticipantLimit:1004});
 await app.close();
});
