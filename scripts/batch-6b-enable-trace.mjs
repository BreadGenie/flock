// Enable the existing opt-in timing trace without resetting the live gateway.
// The temporary inspector is closed before this command returns.
import {readFileSync,readlinkSync} from 'node:fs';
import {resolve} from 'node:path';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import WebSocket from 'ws';

const pid=Number(readFileSync('.dev/server.pid','utf8'));
if(readlinkSync(`/proc/${pid}/cwd`)!==process.cwd()||readFileSync(`/proc/${pid}/cmdline`,'utf8').replaceAll('\0',' ').trim()!=='node packages/server/dist/index.js')throw Error('Gateway ownership mismatch');
const reservation=createServer();
await new Promise((ready,reject)=>{reservation.once('error',reject);reservation.listen(9229,'127.0.0.1',ready);});
await new Promise(ready=>reservation.close(ready));
process.kill(pid,'SIGUSR1');
let endpoint;
for(let i=0;i<50;i++){
 try{const list=await(await fetch('http://127.0.0.1:9229/json/list')).json();endpoint=list[0]?.webSocketDebuggerUrl;if(endpoint)break;}catch{}
 await delay(20);
}
if(!endpoint)throw Error('Owned inspector did not open');
const socket=new WebSocket(endpoint);let sequence=0;const pending=new Map();
socket.on('message',raw=>{const reply=JSON.parse(String(raw));if(pending.has(reply.id)){pending.get(reply.id)(reply);pending.delete(reply.id);}});
await new Promise((ready,reject)=>{socket.once('open',ready);socket.once('error',reject);});
const evaluate=expression=>new Promise((ready,reject)=>{
 const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('Inspector evaluation timed out'));},3000);
 pending.set(id,reply=>{clearTimeout(timer);reply.error||reply.result?.exceptionDetails?reject(Error('Inspector evaluation failed')):ready(reply.result.result.value);});
 socket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true}}));
});
try{
 if(await evaluate('process.pid')!==pid)throw Error('Inspector process mismatch');
 await evaluate('process.env.SCALE_TRACE="1"; true');
 await evaluate('if(!globalThis.__jetbridgeBatchTrace){let previous=performance.now();globalThis.__jetbridgeBatchTrace=setInterval(()=>{const at=performance.now(),gap=at-previous;previous=at;if(gap>200)console.log("SCALE_EVENT_LOOP",JSON.stringify({at:Date.now(),gap,heap:process.memoryUsage().heapUsed,rss:process.memoryUsage().rss}));},50);globalThis.__jetbridgeBatchTrace.unref();}true');
 // Close only our inspector, after disconnecting our sole debugger client.
 await evaluate('setTimeout(()=>process.getBuiltinModule("node:inspector").close(),100);true');
 console.log('TRACE_ENABLED',JSON.stringify({pid,at:Date.now(),cwd:resolve('.')}));
}finally{socket.close();}
await delay(200);
const check=createServer();await new Promise((ready,reject)=>{check.once('error',reject);check.listen(9229,'127.0.0.1',ready);});await new Promise(ready=>check.close(ready));
process.kill(pid,0);
if(Number(readFileSync('.dev/server.pid','utf8'))!==pid)throw Error('Gateway changed during tracing');
const health=await(await fetch('http://127.0.0.1:7880/health')).json();
if(health.status!=='ok')throw Error('Gateway unhealthy after tracing');
console.log('TRACE_GATEWAY_HEALTHY',JSON.stringify({pid,at:Date.now()}));
