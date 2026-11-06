import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {WebSocket} from 'ws';
import {start} from '../packages/server/src/index.js';

test('a stalled room admission does not stall an independent Room',async()=>{
 const original=process.env.CONTROL_URL;let release!:()=>void,entered!:()=>void;
 const enteredPromise=new Promise<void>(r=>entered=r),hold=new Promise<void>(r=>release=r);
 const slow='slow-'+randomUUID();
 const proxy=createServer(async(req,res)=>{
  let raw='';for await(const c of req)raw+=c;
  if(req.url?.endsWith('/consume-grant')&&JSON.parse(raw).room===slow){entered();await hold;}
  const response=await fetch('http://127.0.0.1:8020'+req.url,{method:'POST',headers:{authorization:String(req.headers.authorization),'x-jetbridge-protocol':'1','content-type':'application/json'},body:raw});
  res.statusCode=response.status;res.end(await response.text());
 });
 await new Promise<void>(r=>proxy.listen(8069,'127.0.0.1',r));process.env.CONTROL_URL='http://127.0.0.1:8069';
 const app=await start({port:7869,rtcPort:50119}),sockets:WebSocket[]=[];
 const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 const join=async(room:string)=>{
  const g=await(await fetch('http://127.0.0.1:7869/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({room,subject:'alice'})})).json();
  const ws=new WebSocket('ws://127.0.0.1:7869/signal');sockets.push(ws);await new Promise(r=>ws.once('open',r));
  return new Promise<any>(r=>{ws.on('message',raw=>{const m=JSON.parse(String(raw));if(m.id===1)r(m);});ws.send(JSON.stringify({id:1,method:'join',data:{...g,protocol:1}}));});
 };
 try{
  const first=join(slow);await enteredPromise;
  let timer:NodeJS.Timeout|undefined;
  try{assert.ok((await Promise.race([join('fast-'+randomUUID()),new Promise<any>((_,j)=>{timer=setTimeout(()=>j(Error('unrelated room blocked')),1500);})])).result);}finally{clearTimeout(timer);release();await first;}
 }finally{release();for(const ws of sockets)ws.terminate();await app.close();await new Promise<void>(r=>proxy.close(()=>r()));if(original===undefined)delete process.env.CONTROL_URL;else process.env.CONTROL_URL=original;}
});
