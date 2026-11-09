import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WebSocketServer,WebSocket} from 'ws';
import {Call} from '../packages/sdk-core/src/index.js';
import {MeetingSession} from '../packages/sdk-core/src/session.js';

// SDK shared-stage snapshot: red before batch 8.
test('Call tracks the versioned epoch-gated shared stage and MeetingSession exposes it',async()=>{
  const original=globalThis.WebSocket;globalThis.WebSocket=WebSocket as any;
  const server=new WebSocketServer({port:7841});
  const stageV3={active:true,version:3,epoch:9,members:['cam-a','cam-b'],spotlight:null};
  const stageV4={active:true,version:4,epoch:10,members:['cam-c','cam-a','cam-b'],spotlight:'cam-c'};
  server.on('connection',ws=>ws.on('message',raw=>{
    const m=JSON.parse(String(raw));
    if(m.method==='leave')ws.send(JSON.stringify({id:m.id,result:{}}));
    if(m.method==='join')ws.send(JSON.stringify({id:m.id,result:{actions:[],connection:'viewer',receiverDemandRevision:0,sharedStage:stageV3}}));
  }));
  const call=new Call() as any;
  const session=new MeetingSession(call);
  try{
    await call.connect('ws://127.0.0.1:7841');
    await call.join({token:'t',project:'p',room:'r'});
    assert.deepEqual(call.sharedStage,stageV3,'Call exposes the joined stage snapshot');
    assert.deepEqual(session.getSnapshot().sharedStage,stageV3,'MeetingSession snapshot exposes the stage');
    for(const ws of server.clients){
      ws.send(JSON.stringify({event:'sharedStage',data:stageV4}));
      ws.send(JSON.stringify({event:'sharedStage',data:stageV3}));
    }
    await new Promise(r=>setTimeout(r,200));
    assert.deepEqual(call.sharedStage,stageV4,'stale epoch-gated updates do not rewind the stage');
    assert.deepEqual(session.getSnapshot().sharedStage,stageV4);
    const delayed = call.socket.onmessage;
    await call.leave();
    assert.equal(call.sharedStage, undefined);
    assert.equal(session.getSnapshot().sharedStage, undefined);
    await call.connect('ws://127.0.0.1:7841');
    await call.join({token:'fresh',project:'p',room:'new-room'});
    call.applySharedStage({active:false,version:1,epoch:9,members:[],spotlight:null});
    assert.deepEqual(call.sharedStage,stageV3,'fresh room accepts lower epoch');
    delayed({data:JSON.stringify({event:'sharedStage',data:{...stageV4,epoch:999,members:['old']}})});
    assert.deepEqual(session.getSnapshot().sharedStage,stageV3,'old socket callback cannot contaminate new room');
  }finally{await call.leave().catch(()=>{});for(const ws of server.clients)ws.terminate();await new Promise<void>(r=>server.close(()=>r()));globalThis.WebSocket=original;}
});
