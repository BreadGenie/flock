import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Spool } from '../packages/server/src/metering/spool.js';
test('durable checkpoint survives restart and unknown acceptance without inflation', async () => {
 const path=join(mkdtempSync(join(tmpdir(),'meter-')),'spool.sqlite');
 let spool=new Spool(path);
 spool.append({project:'p',source_id:'transport',boot_id:'b',execution_generation:'g',leg_type:'direct',cumulative:'100'});
 spool.close(); spool=new Spool(path);
 let calls=0;
 await assert.rejects(spool.flush(async b=>{assert.equal(b.sequence,'1');calls++;throw Error('lost response');}));
 spool.close(); spool=new Spool(path);
 await spool.flush(async b=>{assert.equal(b.cumulative,'100');assert.equal(b.sequence,'1');calls++;return {accepted:true};});
 await spool.flush(async ()=>{throw Error('already acknowledged');});
 assert.equal(calls,2);spool.close();
});
import { PathCounter } from '../packages/server/src/metering/counters.js';
test('direct TURN direct switch counts each eligible leg once, waives crossing samples',()=>{
 const c=new PathCounter();
 assert.equal(c.observe('direct','10',0),0n); // baseline excludes setup
 assert.equal(c.observe('direct','110',0),100n);
 assert.equal(c.observe('turn','210',1),0n); // internal SFU output excluded
 assert.equal(c.observe('turn','310',1),0n);
 assert.equal(c.observe('direct','410',2),0n); // uncertain transition waived
 assert.equal(c.observe('direct','510',2),100n);
 assert.equal(c.total,200n);
});
test('restart records an explicit zero-charge unprovable tail',async()=>{
 const path=join(mkdtempSync(join(tmpdir(),'meter-tail-')),'spool.sqlite');
 let spool=new Spool(path);
 spool.append({project:'p',source_id:'t',boot_id:'b',execution_generation:'g',leg_type:'direct',cumulative:'100',window_start:'2026-11-06 00:00:00',window_end:'2026-11-06 00:00:01'});
 spool.close();spool=new Spool(path);spool.recover();
 const rows:any[]=[];await spool.flush(async b=>{rows.push(b);return {accepted:true};});
 assert.equal(rows.length,2);assert.equal(rows[1].waived,true);assert.equal(rows[1].reason,'gateway_restart');assert.equal(rows[1].cumulative,'100');spool.close();
});
