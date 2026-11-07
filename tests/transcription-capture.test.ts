import assert from 'node:assert/strict';
import test from 'node:test';
import {TranscriptionCapture} from '../packages/server/src/transcription/capture.js';

test('capture control refuses participants and encryption and preserves committed audio on stop',async()=>{
 const actions:string[]=[];
 let write:((pcm:Buffer)=>void)|undefined;
 const capture=new TranscriptionCapture({
  call:async (action,body)=>{
   actions.push(action);
   if(action==='append')assert.equal(body.speaker_name,'Ada');
   return {capture:String(body.run),state:action==='stop'?'stopped':'capturing',started_ms:Date.now(),max_ms:14_400_000};
  },
  changed:()=>{},
  names:()=>['Ada'],
  sources:()=>[{id:'track',speaker:()=>({subject:'subject',displayName:'Ada'}),
   tap:async frame=>{write=frame;return ()=>{};}}],
 });
 await assert.rejects(capture.toggle(true,{role:'member',encrypted:false,title:''}),{code:'action_denied'});
 await assert.rejects(capture.toggle(true,{role:'host',encrypted:true,title:''}),{code:'capture_encrypted'});
 const started=await capture.toggle(true,{role:'cohost',encrypted:false,title:'Meeting'});
 assert.equal(started?.state,'capturing');
 await assert.rejects(capture.toggle(true,{role:'host',encrypted:false,title:''}),{code:'capture_busy'});
 write!(Buffer.alloc(4800,1));
 await capture.toggle(false,{role:'host',encrypted:false,title:''});
 assert.deepEqual(actions,['start','append','stop']);
 assert.equal(capture.state?.state,'stopped');
});

test('last leave closes the run and a new host start creates a different capture',async()=>{
 const calls:{action:string;body:Record<string,unknown>}[]=[];
 const states:string[]=[];
 const capture=new TranscriptionCapture({
  call:async (action,body)=>{
   calls.push({action,body});
   return {capture:String(body.run),state:action==='stop'?'stopped':'capturing',started_ms:Date.now(),max_ms:14_400_000};
  },
  changed:state=>states.push(state.state),
  names:()=>[],
  sources:()=>[],
 });
 const host={role:'host',title:'Meeting'};
 const first=await capture.toggle(true,host);
 await capture.stop('last_leave');
 assert.equal(calls[1].body.reason,'last_leave');
 const second=await capture.toggle(true,host);
 assert.notEqual(second?.capture,first?.capture);
 await capture.stop('session_ended');
 assert.deepEqual(states,['capturing','stopped','capturing','stopped']);
});
