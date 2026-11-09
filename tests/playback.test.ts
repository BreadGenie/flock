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
