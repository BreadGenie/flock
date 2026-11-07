import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {WebSocket} from 'ws';
import {connect, type Socket} from 'node:net';
import {start} from '../packages/server/src/index.js';

test('roster pages are bounded and cursor deltas recover missed joins and leaves',async()=>{
 const app=await start({port:7896,rtcPort:30606,testParticipantLimit:4,testRtcTcp:true});
 const sockets:WebSocket[]=[];
 const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 const room='roster-'+randomUUID();
 async function connect(subject:string){
  const grant=await(await fetch('http://127.0.0.1:7896/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({room,subject})})).json();
  const ws=new WebSocket('ws://127.0.0.1:7896/signal');sockets.push(ws);
  const events:any[]=[];let id=0;const pending=new Map<number,(m:any)=>void>();
  ws.on('message',raw=>{const m=JSON.parse(String(raw));if(m.event)events.push(m);else {pending.get(m.id)?.(m);pending.delete(m.id);}});
  await new Promise(r=>ws.once('open',r));
  const request=(method:string,data:any={})=>new Promise<any>((resolve,reject)=>{const n=++id;const t=setTimeout(()=>reject(Error(method+' timeout')),5000);pending.set(n,m=>{clearTimeout(t);m.error?reject(Error(m.error.code)):resolve(m.result);});ws.send(JSON.stringify({id:n,method,data}));});
  const joined=await request('join',{...grant,protocol:1});return {ws,request,joined,events};
 }
 try {
  const a=await connect('a');
  const transport=await a.request('createTransport',{direction:'recv'});
  assert.ok(transport.iceCandidates.some((c:any)=>c.protocol==='tcp'));
  const initial=await a.request('rosterSnapshot',{limit:1});
  assert.equal(initial.items.length,1);assert.equal(initial.next,null);
  const b=await connect('b');const c=await connect('c');
  const changes=await a.request('rosterDeltas',{cursor:initial.cursor,limit:1});
  assert.equal(changes.items.length,1);assert.equal(changes.items[0].participant.subject,'b');assert.equal(changes.more,true);
  const rest=await a.request('rosterDeltas',{cursor:changes.cursor});assert.equal(rest.items[0].participant.subject,'c');
  const page=await a.request('rosterSnapshot',{limit:1});assert.ok(page.next);
  await b.request('leave');
  const page2=await a.request('rosterSnapshot',{next:page.next,limit:1});
  assert.equal(page2.items[0].subject,'b'); // snapshot is stable across departure
  const gone=await a.request('rosterDeltas',{cursor:page.cursor});assert.equal(gone.items[0].removed,b.joined.connection);
  assert.equal(a.events.some(e=>e.event==='participants'),false);
  assert.ok(c.joined.participants.length<=1);
  await assert.rejects(a.request('rosterDeltas',{cursor:999999}),/roster_reset/);
 }finally{for(const s of sockets)s.terminate();await app.close();}
});

test('concurrent admissions reserve room capacity and leave other rooms usable',async()=>{
 const app=await start({port:7868,rtcPort:50117});const sockets:WebSocket[]=[];
 const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 async function join(room:string,subject:string){
  const g=await(await fetch('http://127.0.0.1:7868/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({room,subject})})).json();
  const ws=new WebSocket('ws://127.0.0.1:7868/signal');sockets.push(ws);await new Promise(r=>ws.once('open',r));
  return new Promise<any>(r=>{ws.on('message',raw=>{const m=JSON.parse(String(raw));if(m.id===1)r(m);});ws.send(JSON.stringify({id:1,method:'join',data:{...g,protocol:1}}));});
 }
 try {
  const room='storm-'+randomUUID();const results=await Promise.all(Array.from({length:8},(_,i)=>join(room,String(i))));
  assert.equal(results.filter(r=>r.result).length,2);
  assert.ok(results.filter(r=>r.error).every(r=>['room_full','room_busy'].includes(r.error.code)));
  assert.ok((await join('independent-'+randomUUID(),'other')).result);
 }finally{for(const s of sockets)s.terminate();await app.close();}
});

test('signaling flood closes the connection with the defined slow-consumer policy',{timeout:3000},async()=>{
 const app=await start({port:7868,rtcPort:50117});
 let socket:Socket;
 const ws=new WebSocket('ws://127.0.0.1:7868/signal',{createConnection:options=>(socket=connect(options))});
 try{
  await new Promise(r=>ws.once('open',r));
  const closed=new Promise<any>(r=>ws.once('close',(code,reason)=>r({code,reason:String(reason)})));
  // Hold the public TCP socket corked across all frames: separate writes may
  // otherwise drain between receive turns and never create a pending backlog.
  socket!.cork();
  try {for(let i=0;i<256;i++)ws.send(JSON.stringify({id:i,method:'unknown'}));}
  finally {socket!.uncork();}
  assert.deepEqual(await closed,{code:4008,reason:'slow_consumer'});
 }finally{ws.terminate();await app.close();}
});
