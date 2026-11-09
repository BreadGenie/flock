import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attachTrack} from '../packages/sdk-core/src/session.js';
test('playback rejection retries current element ownership and ignores obsolete completion',async()=>{
 const original=globalThis.MediaStream;
 globalThis.MediaStream=class {constructor(public tracks:any[]){}} as any;
 let reject!:(e:Error)=>void,plays=0;const states:boolean[]=[];
 const element:any={srcObject:null,play(){plays++;return plays===1?new Promise((_,r)=>{reject=r;}):Promise.resolve();},pause(){}};
 try{
  const first=attachTrack(element,{} as any,()=>{},blocked=>states.push(blocked));
  reject(new Error('blocked'));await new Promise(r=>setImmediate(r));
  assert.equal(states.at(-1),true);
  await first.retry();assert.equal(states.at(-1),false);
  first();const second=attachTrack(element,{} as any,()=>{},()=>{});
  const before=plays;await first.retry();assert.equal(plays,before,'detached attachment cannot play replacement');
  second();assert.equal(element.srcObject,null);
 }finally{globalThis.MediaStream=original;}
});
for(const outcome of ['resolve','reject'])test(`late old play ${outcome} cannot affect a new attachment`,async()=>{
 const original=globalThis.MediaStream;globalThis.MediaStream=class {constructor(public tracks:any[]){}} as any;
 let resolve!:()=>void,reject!:(e:Error)=>void;let plays=0;const firstStates:boolean[]=[],secondStates:boolean[]=[];
 const element:any={srcObject:null,pause(){},play(){return ++plays===1?new Promise<void>((ok,fail)=>{resolve=ok;reject=fail;}):Promise.resolve();}};
 try{
  const first=attachTrack(element,{} as any,()=>{},b=>firstStates.push(b));
  const second=attachTrack(element,{} as any,()=>{},b=>secondStates.push(b));const stream=element.srcObject;
  await new Promise(r=>setImmediate(r));const before=[...firstStates];
  if(outcome==='resolve')resolve();else reject(Error('old blocked'));
  await new Promise(r=>setImmediate(r));first();
  assert.equal(element.srcObject,stream);assert.deepEqual(firstStates,before);assert.equal(secondStates.at(-1),false);
  second();
 }finally{globalThis.MediaStream=original;}
});
