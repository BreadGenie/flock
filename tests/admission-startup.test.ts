import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {WebSocket} from 'ws';
import {start} from '../packages/server/src/index.js';

test('two concurrent admissions survive cold execution startup within the join budget',async()=>{
 const original=process.env.CONTROL_URL;let entered!:()=>void;
 const blocked=new Promise<void>(r=>entered=r);let first=true;
 const proxy=createServer(async(req,res)=>{
  let body='';for await(const c of req)body+=c;
  if(req.url?.endsWith('/consume-grant')&&first){first=false;entered();await new Promise(r=>setTimeout(r,350));}
  const response=await fetch('http://127.0.0.1:8020'+req.url,{method:'POST',headers:{authorization:String(req.headers.authorization),'x-jetbridge-protocol':'1'},body});
  res.statusCode=response.status;res.end(await response.text());
 });
 await new Promise<void>(r=>proxy.listen(8056,'127.0.0.1',r));process.env.CONTROL_URL='http://127.0.0.1:8056';
 const app=await start({port:7856,rtcPort:50127});const sockets:WebSocket[]=[];
 const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret,room='cold-admission-'+crypto.randomUUID();
 const mint=async(subject:string)=>(await(await fetch('http://127.0.0.1:7856/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({room,subject})})).json());
 const connect=async()=>{const ws=new WebSocket('ws://127.0.0.1:7856/signal');sockets.push(ws);await new Promise(r=>ws.once('open',r));return {join:(grant:any)=>new Promise<any>(r=>{ws.on('message',raw=>{const m=JSON.parse(String(raw));if(m.id===1)r(m)});ws.send(JSON.stringify({id:1,method:'join',data:{...grant,protocol:1}}));})};};
 try{
  const grants=await Promise.all([mint('first'),mint('second')]),clients=await Promise.all([connect(),connect()]);
  const began=performance.now(),firstJoin=clients[0].join(grants[0]);await blocked;
  const responses=await Promise.all([firstJoin,clients[1].join(grants[1])]);
  console.log('COLD_ADMISSION',JSON.stringify({elapsedMs:performance.now()-began,admitted:responses.filter(r=>r.result).length,errors:responses.filter(r=>r.error).map(r=>r.error.code)}));
  assert.equal(responses.filter(r=>r.result).length,2,'Cold first admission must leave time for the second reserved connection');
  assert.ok(performance.now()-began<3000);
 }finally{for(const ws of sockets)ws.terminate();await app.close();await new Promise(r=>setTimeout(r,100));await new Promise<void>(r=>proxy.close(()=>r()));if(original===undefined)delete process.env.CONTROL_URL;else process.env.CONTROL_URL=original;}
});
