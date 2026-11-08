import {nodeControl} from './fixtures/node-control.js';
const fixture=await nodeControl(import.meta.url);
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
import {start} from '../packages/server/src/index.js';
test('audio selection bounds receiver Consumers to three and excludes self',async()=>{
 const app=await start({port:7867,rtcPort:50126,testParticipantLimit:6});const sockets:WebSocket[]=[];
 const secret=fixture.alpha.secret,room='cleanup-'+randomUUID();
 async function client(subject:string){
  const grant=await (await fetch('http://127.0.0.1:7867/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({room,subject})})).json();
  const ws=new WebSocket('ws://127.0.0.1:7867/signal');sockets.push(ws);await new Promise<void>(r=>ws.once('open',r));let sequence=0;
  const request=(method:string,data:unknown={})=>new Promise<any>((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{ws.off('message',receive);reject(new Error(method+' timed out'));},5000);function receive(raw:Buffer){const m=JSON.parse(String(raw));if(m.id===id){clearTimeout(timer);ws.off('message',receive);resolve(m);}}ws.on('message',receive);ws.send(JSON.stringify({id,method,data}));});
  const joined=await request('join',{...grant,protocol:1});assert.ok(joined.result);return {request,joined:joined.result};
 }
 try{
  const clients=[];for(let i=0;i<5;i++)clients.push(await client('speaker-'+i));
  const receiver=await client('receiver');
  const recv=(await receiver.request('createTransport',{direction:'recv'})).result;
  const ids=[];
  for(const [i,c] of clients.entries()){
    const send=(await c.request('createTransport',{direction:'send'})).result;
    ids.push((await c.request('produce',{transportId:send.id,kind:'audio',rtpParameters:{codecs:[{mimeType:'audio/opus',payloadType:111,clockRate:48000,channels:2}],encodings:[{ssrc:123450+i}],rtcp:{cname:'speaker'}}})).result.id);
  }
  let accepted=0;
  for(const id of ids){const r=await receiver.request('consume',{transportId:recv.id,producerId:id,rtpCapabilities:receiver.joined.rtpCapabilities});if(r.result?.id){accepted++;await receiver.request('resume',{consumerId:r.result.id});}else assert.equal(r.error.code,'policy_paused');}
  assert.equal(accepted,3,'only three audio Consumers may be allocated');
  assert.equal((await receiver.request('mediaInventory')).result.consumers.length,3);
  const selfRecv=(await clients[0].request('createTransport',{direction:'recv'})).result;
  assert.equal((await clients[0].request('consume',{transportId:selfRecv.id,producerId:ids[0],rtpCapabilities:clients[0].joined.rtpCapabilities})).error.code,'scope_mismatch');

 }finally{for(const ws of sockets)ws.terminate();await app.close();}
});
