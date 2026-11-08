import {nodeControl} from './fixtures/node-control.js';
const fixture=await nodeControl(import.meta.url);
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
import {start} from '../packages/server/src/index.js';
test('gateway cleanup is connection-owned and idempotent, and readiness accepts retries',async()=>{
 const app=await start({port:7895,rtcPort:50102});const sockets:WebSocket[]=[];
 const secret=fixture.alpha.secret,room='cleanup-'+randomUUID();
 async function client(subject:string){
  const grant=await (await fetch('http://127.0.0.1:7895/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({room,subject})})).json();
  const ws=new WebSocket('ws://127.0.0.1:7895/signal');sockets.push(ws);await new Promise<void>(r=>ws.once('open',r));let sequence=0;
  const request=(method:string,data:unknown={})=>new Promise<any>((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{ws.off('message',receive);reject(new Error(method+' timed out'));},5000);function receive(raw:Buffer){const m=JSON.parse(String(raw));if(m.id===id){clearTimeout(timer);ws.off('message',receive);resolve(m);}}ws.on('message',receive);ws.send(JSON.stringify({id,method,data}));});
  const joined=await request('join',{...grant,protocol:1});assert.ok(joined.result);return {request,joined:joined.result};
 }
 try{
  const a=await client('a'),b=await client('b');
  const send=(await a.request('createTransport',{direction:'send'})).result;
  const recv=(await b.request('createTransport',{direction:'recv'})).result;
  const producer=(await a.request('produce',{transportId:send.id,kind:'audio',rtpParameters:{codecs:[{mimeType:'audio/opus',payloadType:111,clockRate:48000,channels:2}],encodings:[{ssrc:123456}],rtcp:{cname:'lifecycle'}}})).result;
  assert.ok(producer?.id);
  const consumer=(await b.request('consume',{transportId:recv.id,producerId:producer.id,rtpCapabilities:b.joined.rtpCapabilities})).result;assert.ok(consumer?.id);
  assert.equal((await a.request('requestKeyFrame',{consumerId:consumer.id})).error.code,'scope_mismatch');
  assert.ok((await b.request('requestKeyFrame',{consumerId:consumer.id})).error);
  assert.equal((await a.request('closeConsumer',{consumerId:consumer.id})).error.code,'scope_mismatch');
  assert.equal((await a.request('closeTransport',{transportId:recv.id})).error.code,'scope_mismatch');
  for(let retry=0;retry<2;retry++)assert.ok((await b.request('resume',{consumerId:consumer.id})).result);
  for(let retry=0;retry<2;retry++)assert.ok((await b.request('closeConsumer',{consumerId:consumer.id})).result);
  assert.deepEqual((await b.request('mediaInventory')).result.consumers,[]);
  for(let retry=0;retry<2;retry++)assert.ok((await b.request('closeTransport',{transportId:recv.id})).result);
  assert.deepEqual((await b.request('mediaInventory')).result.transports,[]);
 }finally{for(const ws of sockets)ws.terminate();await app.close();}
});
