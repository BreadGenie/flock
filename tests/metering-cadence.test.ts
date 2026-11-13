import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {metering} from '../packages/server/src/metering/gateway.js';

test('connected duration observations continue while checkpoint acceptance is held',async()=>{
 const dir=mkdtempSync(join(process.cwd(),'.dev/cadence-'));
 const saved=process.env.JETBRIDGE_DATA_DIR;process.env.JETBRIDGE_DATA_DIR=dir;
 let release!:()=>void;const held=new Promise<void>(r=>release=r);const rows:any[]=[];
 let entered!:()=>void;const sending=new Promise<void>(r=>entered=r);
 // Native transport adapter and control acceptance are the module boundaries.
 const transport=Object.assign(new EventEmitter(),{id:'cadence',closed:false,dtlsState:'connected',iceState:'connected',iceSelectedTuple:{remotePort:51000},getStats:async()=>[{bytesSent:1000}]});
 const meter=metering({call:async(method,body)=>{assert.equal(method,'usage-checkpoints');entered();await held;rows.push(...body.checkpoints);return {results:body.checkpoints.map(()=>({accepted:true}))};}},'cadence');
 try{
  meter.track(transport as any,{project:'p',connection:'c',execution_generation:'g',jti:'j',exp:Math.ceil(Date.now()/1000)+60});
  await sending;await delay(2200);release();await delay(700);
  const duration=rows.filter(r=>r.leg_type==='duration');
  assert.ok(duration.length>=3,`only ${duration.length} duration checkpoints while delivery was held`);
  assert.ok(Number(duration.at(-1).cumulative)>=1500);
 }finally{release();await meter.close();if(saved===undefined)delete process.env.JETBRIDGE_DATA_DIR;else process.env.JETBRIDGE_DATA_DIR=saved;rmSync(dir,{recursive:true,force:true});}
});


test('an attachment after authority expiry emits no reversed byte window',async()=>{
 const dir=mkdtempSync(join(process.cwd(),'.dev/expired-meter-'));
 const saved=process.env.JETBRIDGE_DATA_DIR;process.env.JETBRIDGE_DATA_DIR=dir;
 const rows:any[]=[];
 const transport=Object.assign(new EventEmitter(),{id:'expired',closed:false,dtlsState:'connected',iceState:'connected',iceSelectedTuple:{remotePort:51000},getStats:async()=>[{bytesSent:1000}]});
 const meter=metering({call:async(_,body)=>{rows.push(...body.checkpoints);return {results:body.checkpoints.map(()=>({accepted:true}))};}},'expired');
 try{
  meter.track(transport as any,{project:'p',connection:'c',execution_generation:'g',jti:'j',exp:Math.floor(Date.now()/1000)-1});
  await delay(1100);await meter.close();
  assert.ok(rows.every(r=>r.window_end>=r.window_start),JSON.stringify(rows));
  assert.equal(rows.length,0,'no authorized interval exists to checkpoint');
 }finally{if(saved===undefined)delete process.env.JETBRIDGE_DATA_DIR;else process.env.JETBRIDGE_DATA_DIR=saved;rmSync(dir,{recursive:true,force:true});}
});
