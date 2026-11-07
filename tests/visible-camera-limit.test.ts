import {nodeControl} from './fixtures/node-control.js';
const fixture=await nodeControl(import.meta.url);
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
import {start} from '../packages/server/src/index.js';
const demand=(count:number,offset=0)=>Array.from({length:count},(_,i)=>({producerId:'camera-'+(offset+i),spatialLayer:0,temporalLayer:0}));
async function harness(port:number,rtcPort:number,options:Parameters<typeof start>[0]={}){
  const app=await start({port,rtcPort,testParticipantLimit:1004,...options});const sockets:WebSocket[]=[];
  async function client(subject:string){
    const grant=await (await fetch(`http://127.0.0.1:${port}/v1/grants`,{method:'POST',headers:{authorization:`Bearer ${fixture.alpha.secret}`},body:JSON.stringify({room:'visible-'+room,subject})})).json();
    const ws=new WebSocket(`ws://127.0.0.1:${port}/signal`);sockets.push(ws);await new Promise<void>(r=>ws.once('open',r));let sequence=0;
    const request=(method:string,data:unknown={})=>new Promise<any>((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{ws.off('message',receive);reject(new Error(method+' timed out'));},5000);function receive(raw:Buffer){const m=JSON.parse(String(raw));if(m.id===id){clearTimeout(timer);ws.off('message',receive);resolve(m);}}ws.on('message',receive);ws.send(JSON.stringify({id,method,data}));});
    const joined=await request('join',{...grant,protocol:1});assert.ok(joined.result,'admission failed: '+JSON.stringify(joined.error));return {request,joined:joined.result};
  }
  return {app,sockets,client,close:async()=>{for(const ws of sockets)ws.terminate();await app.close();}};
}
let room='';
test('visible cameras default to 16 with pins and recorder on top',async()=>{
  room=randomUUID();
  const h=await harness(7872,50186);
  try{
    const receiver=await h.client('receiver');
    assert.ok((await receiver.request('setReceiverDemand',{revision:1,visible:demand(16)} )).result,'16 visible cameras are accepted by default');
    assert.equal((await receiver.request('setReceiverDemand',{revision:2,visible:demand(17)})).error?.code,'invalid_demand','a 17th visible camera is rejected by default');
    assert.ok((await receiver.request('setReceiverDemand',{revision:2,visible:demand(16),pins:[...demand(1,100)]})).result,'one pin fits on top of 16 visible cameras');
  }finally{await h.close();}
});
test('unconfigured receiver demand defaults to the first 16 cameras',async()=>{
  room=randomUUID();
  const h=await harness(7873,50187);
  try{
    const publishers=await Promise.all(Array.from({length:6},(_,i)=>h.client('publisher-'+i)));
    const videos:string[]=[], sends:string[]=[];
    for(const [pi,p] of publishers.entries()){
      const send=(await p.request('createTransport',{direction:'send'})).result;sends.push(send.id);
      for(let k=0;k<3;k++){
        const v=(await p.request('produce',{transportId:send.id,kind:'video',source:'camera',rtpParameters:{codecs:[{mimeType:'video/VP8',payloadType:96,clockRate:90000}],encodings:[{ssrc:400000+pi*10+k}],rtcp:{cname:'sixteen'}}}));
        assert.ok((v as any).result?.id,'camera produce accepted: '+JSON.stringify((v as any).error));
        videos.push((v as any).result.id);
      }
    }
    assert.equal(videos.length,18);
    const receiver=await h.client('receiver');
    const seen=new Set((receiver.joined.producers??[]).map((p:any)=>p.id));
    const missing=videos.filter(id=>!seen.has(id));
    assert.deepEqual(missing,[],'receiver join observes all 18 cameras, missing: '+JSON.stringify(missing)+' seen: '+seen.size);
    const recv=(await receiver.request('createTransport',{direction:'recv'})).result;
    for(const id of videos.slice(0,16)){
      const c=(await receiver.request('consume',{transportId:recv.id,producerId:id,rtpCapabilities:receiver.joined.rtpCapabilities}));
      assert.ok((c as any).result?.id,'default demand covers the first 16 cameras: '+JSON.stringify((c as any).error));
    }
    assert.equal((await receiver.request('consume',{transportId:recv.id,producerId:videos[16],rtpCapabilities:receiver.joined.rtpCapabilities})).error?.code,'policy_paused','the 17th camera stays outside default demand');
    const screenPublisher=await h.client('screen-publisher');
    const send=(await screenPublisher.request('createTransport',{direction:'send'})).result;
    const screen=(await screenPublisher.request('produce',{transportId:send.id,kind:'video',source:'screen',rtpParameters:{codecs:[{mimeType:'video/VP8',payloadType:96,clockRate:90000}],encodings:[{ssrc:499999}],rtcp:{cname:'screen'}}})).result;
    assert.ok(screen?.id);
    await receiver.request('setReceiverDemand',{revision:1,visible:[]});
    const shared=await receiver.request('consume',{transportId:recv.id,producerId:screen.id,rtpCapabilities:receiver.joined.rtpCapabilities});
    assert.ok(shared.result?.id,'screenshare is delivered above camera demand in an ordinary room: '+JSON.stringify(shared.error));

  }finally{await h.close();}
});
test('visible-camera limit is configurable per gateway',async()=>{
  room=randomUUID();
  const h=await harness(7874,50188,{maxVisibleCameras:25});
  try{
    const receiver=await h.client('receiver');
    assert.ok((await receiver.request('setReceiverDemand',{revision:1,visible:demand(25)})).result,'a configured limit of 25 still accepts 25');
    assert.equal((await receiver.request('setReceiverDemand',{revision:2,visible:demand(26)})).error?.code,'invalid_demand','a configured limit of 25 still rejects 26');
  }finally{await h.close();}
});
