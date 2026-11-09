import {nodeControl} from './fixtures/node-control.js';
const fixture=await nodeControl(import.meta.url);
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
import {start} from '../packages/server/src/index.js';

test('public lifecycle ends native owner, rejoins same room with distinct authority and rejects stale proofs', {timeout:20000}, async()=>{
 const app=await start({port:0,rtcPort:50138});
 const base=`http://127.0.0.1:${(app.server.address() as any).port}`;
 const sockets:WebSocket[]=[];
 const post=async(path:string,b:any)=>{const r=await fetch(base+path,{method:'POST',headers:{authorization:`Bearer ${fixture.alpha.secret}`},body:JSON.stringify(b)});return {...await r.json(),httpStatus:r.status};};
 const room='lifecycle-'+randomUUID();
 const request={room,operation_id:'ensure'};
 const join=async(grant:any)=>{
  const ws=new WebSocket(base.replace('http:','ws:')+'/signal');sockets.push(ws);
  await new Promise<void>(r=>ws.once('open',r));
  const result=new Promise<any>(r=>{const receive=(raw:any)=>{const m=JSON.parse(String(raw));if(m.id===1){ws.off('message',receive);r(m);}};ws.on('message',receive);});
  ws.send(JSON.stringify({id:1,method:'join',data:{...grant,protocol:1}}));return {ws,response:await result};
 };
 try{
  const [first,duplicate]=await Promise.all([post('/v1/sessions/ensure',request),post('/v1/sessions/ensure',request)]);
  assert.deepEqual(first,duplicate);
  assert.equal((await post('/v1/sessions/ensure',{...request,room:'other'})).code,'operation_conflict');
  const mint=(selected:any,subject='alice')=>post('/v1/grants',{room,subject,session:selected.session,incarnation:selected.incarnation});
  const grant=await mint(first);const stale=await mint(first,'bob');
  const live=await join(grant);assert.ok(live.response.result,JSON.stringify(live.response));assert.equal(live.response.result.session,first.session);
  const closed=new Promise<string>(r=>live.ws.once('close',(_,reason)=>r(String(reason))));
  const end={room,session:first.session,operation_id:'end'};
  assert.equal((await post('/v1/sessions/end',end)).httpStatus,200);
  assert.equal(await closed,'end_session');
  let second:any;
  for(let i=0;i<60;i++){
   second=await post('/v1/sessions/ensure',{room,operation_id:'next'});
   if(second.httpStatus===200)break;
   assert.equal(second.code,'session_ending');await new Promise(r=>setTimeout(r,100));
  }
  assert.equal(second.incarnation,2);assert.notEqual(second.session,first.session);
  assert.equal((await join(stale)).response.error.code,'session_ended');
  assert.equal((await post('/v1/moderation',{kind:'spotlight',room,session:first.session,subject:null,operation_id:'stale-moderation'})).code,'scope_mismatch');
  assert.equal((await mint(first)).code,'scope_mismatch');
  assert.equal((await join(await mint(second))).response.result.session,second.session);
  assert.equal((await post('/v1/sessions/end',end)).session,first.session);
  assert.equal((await post('/v1/sessions/get',{room})).session,second.session);
 }finally{for(const ws of sockets)ws.terminate();await app.close();}
});
