// Admission-only storm through the installed packed SDK, with fresh authority per attempt.
import {Call} from '../../examples/two-person/node_modules/@jetbridge/sdk-core/dist/index.js';
import {start} from '../../packages/server/src/index.js';
import {readFileSync} from 'node:fs';
const app=await start({port:7871,rtcPort:50271,testParticipantLimit:1004});
const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
const room='sdk-storm-'+Date.now(),calls:Call[]=[],grants:any[]=[];
try{
 for(let offset=0;offset<1000;offset+=20)grants.push(...await Promise.all(Array.from({length:20},async(_,j)=>{const response=await fetch('http://127.0.0.1:7871/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({room,subject:'storm-'+(offset+j),actions:[]})});const g=await response.json();if(!g.token)throw Error(JSON.stringify(g));return g;})));
 await Promise.all(grants.map(async()=>{const call=new Call();calls.push(call);await call.connect('ws://127.0.0.1:7871/signal');}));
 const began=performance.now();const results=await Promise.all(calls.map(async(call,i)=>{const at=performance.now();try{await call.join(grants[i]);return {joined:true,ms:performance.now()-at};}catch(e:any){return {joined:false,code:e.code,ms:performance.now()-at};}}));
 console.log('SDK_STORM',JSON.stringify({requested:1000,joined:results.filter(r=>r.joined).length,elapsedMs:performance.now()-began,failures:results.filter(r=>!r.joined),joinMs:results.filter(r=>r.joined).map(r=>r.ms)}));
}finally{await Promise.all(calls.map(c=>c.leave().catch(()=>{})));await app.close();}
