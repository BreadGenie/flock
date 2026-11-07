import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
// Fixture RTC ports must not overlap the dev stack's live TURN relay range.
const turnMin=Number(process.env.TURN_MIN_PORT ?? 50200), turnMax=Number(process.env.TURN_MAX_PORT ?? 50400);
const files=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):/\.(ts|mjs|js)$/.test(e.name)?[join(dir,e.name)]:[]);
test('test fixture ports stay outside the TURN relay range',()=>{
 const hits=files('tests').filter(f=>!f.endsWith('port-plan.test.ts')).flatMap(f=>[...readFileSync(f,'utf8').matchAll(/\b(50\d{3})\b/g)].map(m=>Number(m[1])).filter(p=>p>=turnMin&&p<=turnMax).map(p=>`${f}:${p}`));
 assert.deepEqual(hits,[]);
});
