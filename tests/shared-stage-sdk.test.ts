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
  const stageFresh={active:false,version:0,epoch:0,members:[],spotlight:null};
  const stageV4={active:true,version:4,epoch:10,members:['cam-c','cam-a','cam-b'],spotlight:'cam-c'};
  server.on('connection',ws=>ws.on('message',raw=>{
    const m=JSON.parse(String(raw));
    if(m.method==='leave')ws.send(JSON.stringify({id:m.id,result:{}}));
    if(m.method==='join')ws.send(JSON.stringify({id:m.id,result:{actions:[],connection:'viewer',receiverDemandRevision:0,sharedStage:m.data.room==='new-room'?stageFresh:stageV3}}));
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
    call.applySharedStage({active:true,version:-1,epoch:0,members:['stale'],spotlight:null});
    assert.deepEqual(call.sharedStage,stageFresh,'fresh room accepts lower epoch');
    delayed({data:JSON.stringify({event:'sharedStage',data:{...stageV4,epoch:999,members:['old']}})});
    assert.deepEqual(session.getSnapshot().sharedStage,stageFresh,'old socket callback cannot contaminate new room');
  }finally{await call.leave().catch(()=>{});for(const ws of server.clients)ws.terminate();await new Promise<void>(r=>server.close(()=>r()));globalThis.WebSocket=original;}
});

test('recovery rejects a fresh grant for a different room before admission',async()=>{
 const original=globalThis.WebSocket;globalThis.WebSocket=WebSocket as any;
 const server=new WebSocketServer({port:0});await new Promise<void>(r=>server.once('listening',r));
 let joins=0;
 server.on('connection',ws=>ws.on('message',raw=>{const m=JSON.parse(String(raw));if(m.method==='leave')ws.send(JSON.stringify({id:m.id,result:{}}));if(m.method==='join'){joins++;ws.send(JSON.stringify({id:m.id,result:{actions:[],connection:'viewer'}}));}}));
 const call=new Call({recovery:{freshGrant:async()=>({token:'fresh',project:'p',room:'wrong'})}});
 const session=new MeetingSession(call);
 try{
  await session.join(`ws://127.0.0.1:${(server.address() as any).port}`,{token:'first',project:'p',room:'right'});
  await assert.rejects(call.renew(),{code:'scope_mismatch'});
  const error=new Promise<Error>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('no terminal recovery error')),3000);session.subscribe(()=>{if(session.getSnapshot().error){clearTimeout(timer);resolve(session.getSnapshot().error!);}});});
  for(const ws of server.clients)ws.close();
  assert.equal((await error as any).code,'scope_mismatch');
  assert.equal(joins,1);
  assert.equal(session.getSnapshot().recovery,'authority_required');
 }finally{await session.leave();for(const ws of server.clients)ws.terminate();await new Promise<void>(r=>server.close(()=>r()));globalThis.WebSocket=original;}
});

test('session exposes bounded exhausted recovery and leave cancels delayed fresh authority',async()=>{
 const original=globalThis.WebSocket;globalThis.WebSocket=WebSocket as any;
 const server=new WebSocketServer({port:0});await new Promise<void>(r=>server.once('listening',r));
 let joins=0;
 server.on('connection',ws=>ws.on('message',raw=>{const m=JSON.parse(String(raw));if(m.method==='join'){joins++;ws.send(JSON.stringify({id:m.id,result:{actions:[],connection:'viewer'}}));}}));
 const url=`ws://127.0.0.1:${(server.address() as any).port}`;
 let attempts=0;
 const exhausted=new MeetingSession({recovery:{freshGrant:async()=>{attempts++;throw new Error('Backend unavailable');}}});
 let release!:(grant:{token:string;project:string;room:string})=>void,requested!:()=>void;
 const waiting=new Promise<void>(r=>{requested=r;});
 const cancelled=new MeetingSession({recovery:{freshGrant:()=>{requested();return new Promise(r=>{release=r;});}}});
 try{
  await exhausted.join(url,{token:'first',project:'p',room:'r'});
  const terminal=new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Recovery exceeded existing budget')),5000);exhausted.subscribe(()=>{if(exhausted.getSnapshot().recovery==='exhausted'){clearTimeout(timer);resolve();}});});
  for(const ws of server.clients)ws.close();await terminal;
  assert.equal(attempts,4);assert.equal(exhausted.getSnapshot().state,'closed');
  await cancelled.join(url,{token:'second',project:'p',room:'r'});
  for(const ws of server.clients)ws.close();await waiting;
  await cancelled.leave();release({token:'late',project:'p',room:'r'});
  await new Promise(r=>setImmediate(r));assert.equal(joins,2);assert.equal(cancelled.getSnapshot().state,'closed');assert.equal(cancelled.getSnapshot().recovery,undefined);
 }finally{await exhausted.leave();await cancelled.leave();for(const ws of server.clients)ws.terminate();await new Promise<void>(r=>server.close(()=>r()));globalThis.WebSocket=original;}
});
