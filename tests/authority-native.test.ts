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
