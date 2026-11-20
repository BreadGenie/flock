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

test('state changes publish durable evidence without moving the native observation cadence',async()=>{
 const dir=mkdtempSync(join(process.cwd(),'.dev/event-cadence-'));
 const saved=process.env.JETBRIDGE_DATA_DIR;process.env.JETBRIDGE_DATA_DIR=dir;
 let reads=0;
 const transport=Object.assign(new EventEmitter(),{id:'events',closed:false,dtlsState:'connected',iceState:'connected',iceSelectedTuple:{remotePort:51000},getStats:async()=>{reads++;return [{bytesSent:1000}];}});
 const meter=metering({call:async(_,body)=>({results:body.checkpoints.map(()=>({accepted:true}))})},'events');
 try{
  meter.track(transport as any,{project:'p',connection:'c',execution_generation:'g',jti:'j',exp:Math.ceil(Date.now()/1000)+60});
  transport.emit('iceselectedtuplechange');transport.emit('icestatechange');transport.emit('dtlsstatechange');
  await delay(100);
  assert.equal(reads,0,'state events must not introduce earlier counter baselines or extra eligible duration');
 }finally{await meter.close();if(saved===undefined)delete process.env.JETBRIDGE_DATA_DIR;else process.env.JETBRIDGE_DATA_DIR=saved;rmSync(dir,{recursive:true,force:true});}
});

test('transport replacement keeps the connection duration cumulative monotonic',async()=>{
 const dir=mkdtempSync(join(process.cwd(),'.dev/replacement-cadence-'));
 const saved=process.env.JETBRIDGE_DATA_DIR;process.env.JETBRIDGE_DATA_DIR=dir;
 const rows:any[]=[];
 const transport=(id:string)=>Object.assign(new EventEmitter(),{id,closed:false,dtlsState:'connected',iceState:'connected',iceSelectedTuple:{remotePort:51000},getStats:async()=>[{bytesSent:1000}]});
 const a=transport('old'),b=transport('new');
 const meter=metering({call:async(_,body)=>{rows.push(...body.checkpoints);return {results:body.checkpoints.map(()=>({accepted:true}))};}},'replacement');
 const binding={project:'p',connection:'c',execution_generation:'g',jti:'j',exp:Math.ceil(Date.now()/1000)+60};
 try{
  meter.track(a as any,binding);await delay(1700);a.closed=true;await delay(700);
  meter.track(b as any,binding);await delay(1700);await meter.close();
  const duration=rows.filter(r=>r.leg_type==='duration');assert.ok(duration.length>=4);
  for(let i=1;i<duration.length;i++)assert.ok(BigInt(duration[i].cumulative)>=BigInt(duration[i-1].cumulative),'replacement reused a source identity with a reset counter');
 }finally{if(saved===undefined)delete process.env.JETBRIDGE_DATA_DIR;else process.env.JETBRIDGE_DATA_DIR=saved;rmSync(dir,{recursive:true,force:true});}
});

test('one sampler pass stages one contiguous connection interval across overlapping native transports',{timeout:10000},async()=>{
 const dir=mkdtempSync(join(process.cwd(),'.dev/union-cadence-'));
 const saved=process.env.JETBRIDGE_DATA_DIR;process.env.JETBRIDGE_DATA_DIR=dir;
 let resolve!: (rows:any[])=>void;const observed=new Promise<any[]>(r=>resolve=r);
 const transport=(id:string)=>Object.assign(new EventEmitter(),{id,closed:false,dtlsState:'connected',iceState:'connected',iceSelectedTuple:{remotePort:51000},getStats:async()=>{await delay(2);return [{bytesSent:1000}];}});
 const meter=metering({call:async(_,body)=>{const duration=body.checkpoints.filter((r:any)=>r.leg_type==='duration');if(duration.length)resolve(duration);return {results:body.checkpoints.map(()=>({accepted:true}))};}},'union-cadence');
 const binding={project:'p',connection:'c',execution_generation:'g',jti:'j',exp:Math.ceil(Date.now()/1000)+60};
 try{
  meter.track(transport('a') as any,binding);meter.track(transport('b') as any,binding);
  const duration=await observed;
  assert.equal(duration.length,1,'the two overlapping transports belong to one connection observation in this pass');
  assert.equal(duration[0].source_id.startsWith('connection-c-duration-'),true);
 }finally{await meter.close();if(saved===undefined)delete process.env.JETBRIDGE_DATA_DIR;else process.env.JETBRIDGE_DATA_DIR=saved;rmSync(dir,{recursive:true,force:true});}
});

import {writeFileSync,appendFileSync,readFileSync} from 'node:fs';
function relayFixture(t:any,hold=false){
 t.mock.timers.enable({apis:['Date','setInterval'],now:Date.UTC(2026,10,14)});
 const dir=mkdtempSync(join(process.cwd(),'.dev/relay-expiry-')),log=join(dir,'turn.log');
 const saved=process.env.JETBRIDGE_DATA_DIR,savedLimit=process.env.JETBRIDGE_METERING_MAX_CURSORS;
 process.env.JETBRIDGE_DATA_DIR=dir;process.env.JETBRIDGE_METERING_MAX_CURSORS='3';
 const expires=Math.floor(Date.now()/1000)+2,port=Number(readFileSync('.dev/turnserver.conf','utf8').match(/^min-port=(\d+)/m)![1]);
 const line=(n:number,options={expires,jti:'j',allocation:9001,port})=>`JETBRIDGE_METER generation=0123456789abcdef0123456789abcdef allocation=${options.allocation} username=${options.expires}:p:s:${options.jti} relay=127.0.0.1:${options.port} cumulative=${n}\n`;
 writeFileSync(log,line(100));
 let release!:()=>void;const held=new Promise<void>(r=>release=r);let first=true;
 const transport=Object.assign(new EventEmitter(),{id:'relay-expiry',closed:false,dtlsState:'connected',iceState:'connected',iceSelectedTuple:{remoteIp:'127.0.0.1',remotePort:port},getStats:async()=>{if(first){first=false;if(hold)await held;}return [{bytesSent:1000}];}});
 const rows:any[]=[],high=new Map<string,any>();
 const identity=(r:any)=>JSON.stringify([r.project,r.source_id,r.boot_id,r.execution_generation,r.leg_type]);
 const meter=metering({call:async(method,body)=>{
  if(method==='usage-checkpoints'){for(const r of body.checkpoints){rows.push(r);high.set(identity(r),r);}return {results:body.checkpoints.map(()=>({accepted:true}))};}
  assert.equal(method,'usage-retirement');return {retired:body.sources.filter((s:any)=>{const r=high.get(s.identity);return r?.sequence===s.sequence&&r.waived&&['unprovable_close_tail','gateway_restart'].includes(r.reason);})};
 }},'relay-expiry',{turnLog:log});
 meter.track(transport as any,{project:'p',connection:'c',execution_generation:'g',jti:'j',exp:expires});
 const settle=()=>new Promise<void>(r=>setImmediate(r));
 const advance=async(ms=500)=>{t.mock.timers.tick(ms);await settle();};
 const until=async(check:()=>boolean)=>{for(let i=0;i<8&&!check();i++)await advance();assert.ok(check(),'relay terminal custody did not drain');};
 return {meter,rows,expires,port,transport,release,advance,until,settle,write:(n:number,options?:Parameters<typeof line>[1])=>appendFileSync(log,line(n,options)),turn:()=>rows.filter(r=>r.leg_type==='turn'),close:async()=>{
  release();try{await meter.close();}finally{if(saved===undefined)delete process.env.JETBRIDGE_DATA_DIR;else process.env.JETBRIDGE_DATA_DIR=saved;if(savedLimit===undefined)delete process.env.JETBRIDGE_METERING_MAX_CURSORS;else process.env.JETBRIDGE_METERING_MAX_CURSORS=savedLimit;rmSync(dir,{recursive:true,force:true});t.mock.timers.reset();}
 }};
}
test('native relay expiry flushes the last counter at the allocation deadline despite grant renewal',async t=>{
 const f=relayFixture(t,true);
 try{
  await f.advance();f.write(200);f.meter.renew('c',f.expires+60);
  await f.advance(2500);f.release();await f.settle();
  await f.until(()=>f.turn().some(r=>r.cumulative==='100'&&!r.waived));
  assert.ok(f.turn().every(r=>Date.parse(r.window_end.replace(' ','T')+'Z')<=f.expires*1000),'relay window crossed its authenticated allocation deadline');
  await f.until(()=>f.turn().some(r=>r.reason==='unprovable_close_tail')&&f.meter.health().cursors.used===2);
  assert.equal(f.turn().at(-1).cumulative,'100');assert.equal(f.meter.health().pending,0);
 }finally{await f.close();}
});
test('native relay expiry closes a quiet allocation and ignores expired log replay without starving other observations',async t=>{
 const f=relayFixture(t);
 try{
  await f.advance();f.write(200);f.meter.renew('c',f.expires+60);await f.advance();await f.advance();
  assert.equal(f.meter.health().cursors.full,true);
  await f.until(()=>f.turn().some(r=>r.reason==='unprovable_close_tail')&&f.meter.health().cursors.used===2);
  const count=f.turn().length;f.meter.checkpoint();await f.settle();
  const before=BigInt(f.rows.filter(r=>r.leg_type==='duration').at(-1).cumulative);
  f.write(9999);await f.advance();await f.advance();f.meter.checkpoint();await f.settle();
  assert.equal(f.turn().length,count,'expired allocation reappeared');
  assert.ok(BigInt(f.rows.filter(r=>r.leg_type==='duration').at(-1).cumulative)>before,'expired log replay blocked live observations');
  assert.equal(f.meter.health().cursors.used,2);
 }finally{await f.close();}
});

test('fresh relay credentials remain metered after renewal on the existing transport',async t=>{
 const f=relayFixture(t);
 try{
  await f.advance();f.meter.renew('c',f.expires+60,'fresh-grant');
  await f.advance(2500);
  await f.until(()=>f.meter.health().cursors.used===2);
  const fresh={expires:f.expires+60,jti:'fresh-grant',allocation:9002,port:f.port+2};
  f.transport.iceSelectedTuple.remotePort=fresh.port;
  f.write(300,fresh);await f.advance();f.write(500,fresh);await f.advance();
  await f.until(()=>f.turn().some(r=>r.jti==='fresh-grant'&&r.cumulative==='200'&&!r.waived));
  const row=f.turn().find(r=>r.jti==='fresh-grant'&&!r.waived);
  assert.equal(row.connection,'c');assert.equal(row.execution_generation,'g');
  assert.ok(f.turn().filter(r=>r.jti==='j').every(r=>Date.parse(r.window_end.replace(' ','T')+'Z')<=f.expires*1000),'new credentials extended an old allocation');
 }finally{await f.close();}
});

test('opt-in SFU relay estimate supplies a separate TURN checkpoint without double counting',async t=>{
 const dir=mkdtempSync(join(process.cwd(),'.dev/relay-sfu-'));
 const priorDir=process.env.JETBRIDGE_DATA_DIR,priorSource=process.env.JETBRIDGE_TURN_OCTET_SOURCE;
 process.env.JETBRIDGE_DATA_DIR=dir;
 process.env.JETBRIDGE_TURN_OCTET_SOURCE='sfu-estimate';
 t.mock.timers.enable({apis:['Date','setInterval'],now:Date.UTC(2026,10,14)});
 const config=readFileSync('.dev/turnserver.conf','utf8');
 const port=Number(config.match(/^min-port=(\d+)/m)![1]);
 const directPort=Number(config.match(/^max-port=(\d+)/m)![1])+1;
 const relayIp=config.match(/^relay-ip=(.+)$/m)?.[1]??'127.0.0.1';
 const log=join(dir,'turn.log');
 const expiry=Math.floor(Date.now()/1000)+60;
 const logging=(count:number)=>appendFileSync(log,`JETBRIDGE_METER generation=0123456789abcdef0123456789abcdef allocation=123 username=${expiry}:p:s:j relay=127.0.0.1:${port} cumulative=${count}\n`);
 let sent=0;
 const transport=Object.assign(new EventEmitter(),{id:'sfu-estimate',closed:false,dtlsState:'connected',iceState:'connected',iceSelectedTuple:{remoteIp:relayIp,remotePort:port,protocol:'udp'},getStats:async()=>[{bytesSent:sent}]});
 const rows:any[]=[];
 const meter=metering({call:async(method,body)=>{
  if(method==='usage-retirement')return {retired:[]};
  rows.push(...body.checkpoints);
  return {results:body.checkpoints.map(()=>({accepted:true}))};
 }},'sfu-estimate',{turnLog:log});
 const sample=async()=>{t.mock.timers.tick(500);await new Promise(r=>setImmediate(r));};
 try{
  meter.track(transport as any,{project:'p',connection:'c',execution_generation:'g',jti:'j',exp:expiry});
  logging(100);await sample();
  sent=73;logging(200);await sample();await sample();
  transport.iceSelectedTuple.remoteIp='192.0.2.1';
  transport.emit('iceselectedtuplechange');
  await sample();
  sent=90;await sample();
  transport.iceSelectedTuple.remotePort=directPort;
  transport.emit('iceselectedtuplechange');
  sent=100;await sample();
  sent=110;await sample();
  await meter.close();
  assert.deepEqual([...new Set(rows.filter(row=>row.leg_type==='turn'&&row.cumulative!=='0').map(row=>row.cumulative))],['73']);
  assert.deepEqual([...new Set(rows.filter(row=>row.leg_type==='direct'&&row.cumulative!=='0').map(row=>row.cumulative))],['10']);
 }finally{
  if(priorDir===undefined)delete process.env.JETBRIDGE_DATA_DIR;else process.env.JETBRIDGE_DATA_DIR=priorDir;
  if(priorSource===undefined)delete process.env.JETBRIDGE_TURN_OCTET_SOURCE;else process.env.JETBRIDGE_TURN_OCTET_SOURCE=priorSource;
  rmSync(dir,{recursive:true,force:true});
 }
});
