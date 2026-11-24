import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
// Fixture RTC ports must not overlap the dev stack's live TURN relay range.
const turnMin=Number(process.env.TURN_MIN_PORT ?? 50200), turnMax=Number(process.env.TURN_MAX_PORT ?? 50478);
const files=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):/\.(ts|mjs|js)$/.test(e.name)?[join(dir,e.name)]:[]);
test('test fixture ports stay outside the TURN relay range',()=>{
 const hits=files('tests').filter(f=>!f.endsWith('port-plan.test.ts')).flatMap(f=>[...readFileSync(f,'utf8').matchAll(/\b(50\d{3})\b/g)].map(m=>Number(m[1])).filter(p=>p>=turnMin&&p<=turnMax).map(p=>`${f}:${p}`));
 assert.deepEqual(hits,[]);
});

test('production Worker ports exclude TURN and the isolated fixture block',async()=>{
 const {workerPortPlan}=await import('../packages/server/src/execution.js');
 assert.deepEqual(workerPortPlan(50000,4),[50000,50001,50002,50003]);
 assert.throws(()=>workerPortPlan(50199,2),/reserved/);
 assert.throws(()=>workerPortPlan(50200,1),/reserved/);
 assert.throws(()=>workerPortPlan(50478,1),/reserved/);
 assert.deepEqual(workerPortPlan(50479,1),[50479]);
 assert.throws(()=>workerPortPlan(50089,2),/reserved/);
 assert.throws(()=>workerPortPlan(65535,2),/invalid/);
});

test('the additional Suite pilot relay ports avoid tracked fixture sockets',async()=>{
 const {suitePilotTurn}=await import('../scripts/turn-config.mjs');
 const hits=[...files('tests'),...files('scripts'),...files('docs/suite-adapter-assets')]
  .filter(f=>!f.endsWith('port-plan.test.ts')&&!f.endsWith('turn-config.mjs'))
  .flatMap(f=>[...readFileSync(f,'utf8').matchAll(/\b(50\d{3})\b/g)]
   .map(m=>Number(m[1])).filter(p=>p>=50800&&p<=suitePilotTurn.maxPort).map(p=>`${f}:${p}`));
 assert.deepEqual(hits,[]);
});
