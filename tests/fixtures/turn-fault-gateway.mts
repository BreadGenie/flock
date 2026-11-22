import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {copyFileSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {start} from '../../packages/server/src/index.js';

const controlData=process.env.TURN_TEST_CONTROL_DATA ?? '.dev/data';
const {secret,project='alpha'}=JSON.parse(readFileSync(resolve(controlData,'backend-alpha.json'),'utf8'));
const healthFile=process.env.TURN_HEALTH_FILE;
const dataDir=process.env.JETBRIDGE_DATA_DIR;
assert.ok(healthFile && dataDir);
const state=JSON.parse(readFileSync(healthFile,'utf8'));
copyFileSync(resolve(controlData,'fleet-secret'),resolve(dataDir,'fleet-secret'));
const app=await start({port:0,rtcPort:50195,workerCount:1});
const address=app.server.address();
assert.ok(address && typeof address === 'object');
const base='http://127.0.0.1:'+address.port;
const sockets: WebSocket[]=[];
const seconds=Number(process.argv[2]);
try{
 const room='turn-fault-'+randomUUID();
 const mint=async (subject:string)=>{
  const response=await fetch(base+'/v1/grants',{
   method:'POST',headers:{authorization:'Bearer '+secret},body:JSON.stringify({room,subject,ttl:120}),
  });
  assert.equal(response.status,200);
  const {token}=await response.json();
  assert.equal(typeof token,'string');
  return token;
 };
 let sequence=0;
 const client=async()=>{
  const ws=new WebSocket(base.replace('http:','ws:')+'/signal');
  sockets.push(ws);
  await once(ws,'open');
  return async(method:string,data:unknown)=>{
   const n=++sequence;
   const answer=new Promise<any>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('RPC timeout')),2000);
    function onMessage(message:Buffer){
     const result=JSON.parse(message.toString());
     if(result.id!==n)return;
     ws.off('message',onMessage);
     clearTimeout(timer);
     resolve(result);
    }
    ws.on('message',onMessage);
   });
   ws.send(JSON.stringify({id:n,method,data}));
   return answer;
  };
 };
 const first=await client();
 const grant=await mint('held');
 const join=await first('join',{token:grant,project,room,protocol:1});
 assert.ok(join.result?.iceServers?.length,'initial admission issued TURN credentials');
 const renewal=await mint('held');
 const freshGrant=await mint('fresh');
 const recoveredGrant=await mint('after-recovery');
 const second=await client();
 const health=async()=>{
  const response=await fetch(base+'/health',{signal:AbortSignal.timeout(3000)});
  assert.equal(response.status,200,'gateway must remain ready while TURN recovers');
  const {turn,turnAvailable}=await response.json();
  assert.equal(turnAvailable,turn.status==='ready');
  return turn;
 };
 process.kill(state.supervisorPid,'SIGSTOP');
 const faultAt=performance.now();
 while((await health()).status==='ready'){
  assert.ok(performance.now()-faultAt<2000,'gateway continued to report stale TURN readiness');
  await delay(10);
 }
 const [renew,admit,roster]=await Promise.all([
  first('renew',{token:renewal}),
  second('join',{token:freshGrant,project,room,protocol:1}),
  first('rosterSnapshot',{}),
 ]);
 for (const reply of [renew,admit]) {
  assert.equal(reply.error?.code,undefined);
  assert.equal(reply.result?.relayUnavailable,true);
  assert.ok(reply.result?.iceServers?.length===0);
 }
 assert.ok(roster.result,'existing signaling remains usable');
 const recovering=await health();
 assert.equal(recovering.status,'unavailable');
 console.log('TURN unavailable: join and renewal succeeded without credentials, existing WebSocket and gateway remained live');
 let recovered;
 do {
  assert.ok(performance.now()-faultAt<10000,'gateway never recovered TURN readiness');
  await delay(10);
  recovered=await health();
 } while (recovered.status==='unavailable');
 assert.equal(recovered.status,'ready');
 assert.notEqual(recovered.generation,state.generation);
 const third=await client();
 const [renewed,joined]=await Promise.all([
  second('renew',{token:await mint('fresh')}),
  third('join',{token:recoveredGrant,project,room,protocol:1}),
 ]);
 assert.equal(renewed.result?.relayUnavailable,undefined);
 assert.equal(joined.result?.relayUnavailable,undefined);
 assert.ok(renewed.result?.iceServers?.length,'renewed admission supplied TURN credentials');
 assert.ok(joined.result?.iceServers?.length,'new admission supplied TURN credentials');
 console.log(`recovered generation ${state.generation} -> ${recovered.generation} in ${Math.round(performance.now()-faultAt)}ms`);

 const deadline=performance.now()+seconds*1000;
 let samples=0;
 while(performance.now()<deadline){
  const current=await health();
  assert.deepEqual(current,{status:'ready',generation:recovered.generation});
  if(samples++%24===0){
   const owner=JSON.parse(readFileSync(process.env.TURN_HEALTH_FILE!,'ascii'));
   console.log('stress sample', JSON.stringify({generation:owner.generation,scans:owner.scans,
    maxScanGap:owner.maxScanGap,maxDispatchDelay:owner.maxDispatchDelay,load:readFileSync('/proc/loadavg','ascii').trim()}));
  }
  await delay(250);
 }
 console.log(`samples=${samples} duration_s=${seconds} gateway and generation ready`);

}finally{
 for(const ws of sockets)ws.close();
 await app.close();
}
