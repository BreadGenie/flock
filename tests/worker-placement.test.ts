import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
import {start} from '../packages/server/src/index.js';
for(const limit of [1,2])test(`one Media Session spills at ${limit} participants and assigns endpoint ports by Worker index`,async()=>{
 const app=await start({port:0,rtcPort:50170,workerCount:2,roomWorkerParticipantLimit:limit,testParticipantLimit:6});
 const port=(app.server.address() as any).port,base=`http://127.0.0.1:${port}`;
 const sockets:WebSocket[]=[];
 const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 try{
  const health=await (await fetch(base+'/health')).json();assert.equal(health.workers.length,2);
  const room='placement-'+randomUUID(),homes:string[]=[],ports:number[]=[];
  for(let i=0;i<4;i++){
   const grant=await(await fetch(base+'/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({room,subject:'p'+i,actions:['subscribe']})})).json();
   const ws=new WebSocket(base.replace('http:','ws:')+'/signal');sockets.push(ws);await new Promise(r=>ws.once('open',r));
   const request=(id:number,method:string,data:any)=>new Promise<any>((resolve,reject)=>{const receive=(raw:any)=>{const m=JSON.parse(String(raw));if(m.id===id){ws.off('message',receive);if(m.error)reject(Error(JSON.stringify(m.error)));else resolve(m.result);}};ws.on('message',receive);ws.send(JSON.stringify({id,method,data}));});
   const joined=await request(1,'join',{...grant,protocol:1});homes.push(joined.execution.shard);
   const transport=await request(2,'createTransport',{direction:'recv'});ports.push(transport.iceCandidates.find((c:any)=>c.protocol==='udp').port);
  }
  let observed=await(await fetch(base+'/health')).json();
  const until=Date.now()+3000;while(observed.workers.some((w:any)=>w.transports!==2||w.cpu.percent===null)&&Date.now()<until){await new Promise(r=>setTimeout(r,100));observed=await(await fetch(base+'/health')).json();}
  for(const worker of observed.workers){assert.equal(worker.transports,2);assert.equal(worker.consumers,0);assert.equal(worker.pipes.transports,0);assert.equal(typeof worker.cpu.percent,'number');assert.ok(worker.udp.receive>0);assert.ok(worker.udp.send>0);assert.equal(worker.udp.drops,0);}
  console.log('WORKER_OBSERVABILITY',JSON.stringify(observed.workers));
  assert.deepEqual(ports,limit===1?[50170,50171,50170,50171]:[50170,50170,50171,50171]);
  assert.equal(new Set(homes).size,2);assert.equal(homes[0],homes[limit===1?2:1]);assert.equal(homes[2],homes[limit===1?0:3]);
 }finally{for(const ws of sockets)ws.terminate();await app.close();}
});

test('ordinary 2-, 3- and 10-person rooms stay on one Worker without pipes; new rooms balance',async()=>{
 const app=await start({port:0,rtcPort:50176,workerCount:3,testParticipantLimit:10});
 const base=`http://127.0.0.1:${(app.server.address() as any).port}`,sockets:WebSocket[]=[];
 const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 try{
  for(const size of [2,3,10]){
   const room='affinity-'+randomUUID(),homes:string[]=[];
   for(let i=0;i<size;i++){
    const grant=await(await fetch(base+'/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({room,subject:'p'+i,actions:['subscribe']})})).json();
    const ws=new WebSocket(base.replace('http:','ws:')+'/signal');sockets.push(ws);await new Promise(r=>ws.once('open',r));
    const joined=await new Promise<any>((resolve,reject)=>{ws.on('message',raw=>{const m=JSON.parse(String(raw));if(m.id===1){if(m.error)reject(Error(JSON.stringify(m.error)));else resolve(m.result);}});ws.send(JSON.stringify({id:1,method:'join',data:{...grant,protocol:1}}));});
    homes.push(joined.execution.shard);
   }
   assert.equal(new Set(homes).size,1);
   const health=await(await fetch(base+'/health')).json();
   assert.equal(health.pipes.pairs,0);assert.equal(health.pipes.representations,0);
   assert.equal(homes[0],String([2,3,10].indexOf(size)));
   console.log('ROOM_AFFINITY_PROOF',JSON.stringify({size,home:homes[0],workers:health.workers.map((w:any)=>w.participants),pipes:health.pipes}));
  }
 }finally{for(const ws of sockets)ws.terminate();await app.close();}
});
