import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
import {start} from '../packages/server/src/index.js';
test('one Media Session assigns home Workers by load and endpoint ports by Worker index',async()=>{
 const app=await start({port:0,rtcPort:50170,workerCount:2,testParticipantLimit:6});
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
  assert.deepEqual(ports,[50170,50171,50170,50171]);
  assert.equal(new Set(homes).size,2);assert.equal(homes[0],homes[2]);assert.equal(homes[1],homes[3]);
 }finally{for(const ws of sockets)ws.terminate();await app.close();}
});
