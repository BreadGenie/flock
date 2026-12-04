import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
// The merge gate matches a browser failure to an entry by its exact test title.
// A renamed or removed test would otherwise leave an entry that excuses nothing.
type Entry={browser:string;file:string;case:string;symptom:string;observations:string};
type Suite={file:string;title:string;specs?:{title:string}[];suites?:Suite[]};
const entries:Entry[]=JSON.parse(readFileSync('tests/known-intermittent.json','utf8'));

function titles(suite:Suite,prefix:string[]=[]):string[]{
 // Titles of top-level tests are bare; tests inside describe blocks carry its path.
 const path=suite.title===suite.file?prefix:[...prefix,suite.title];
 return [...(suite.specs??[]).map(spec=>[...path,spec.title].join(' › ')),...(suite.suites??[]).flatMap(child=>titles(child,path))];
}

test('every known-intermittent entry names an existing browser test',()=>{
 const listing=JSON.parse(execFileSync('node_modules/.bin/playwright',['test','--list','--reporter=json'],{
  encoding:'utf8',maxBuffer:64*1024*1024,env:{...process.env,PLAYWRIGHT_HOST_PLATFORM_OVERRIDE:'ubuntu24.04-x64'},
 })) as {suites:Suite[]};
 const byFile=new Map(listing.suites.map(suite=>[suite.file,new Set(titles(suite))]));
 const missing=entries.filter(entry=>!byFile.get(entry.file)?.has(entry.case)).map(entry=>`${entry.browser} ${entry.file}: ${entry.case}`);
 assert.deepEqual(missing,[]);
});

test('known-intermittent entries are complete and distinct',()=>{
 const seen=new Set<string>();
 for(const entry of entries){
  assert.deepEqual(Object.keys(entry).sort(),['browser','case','file','observations','symptom']);
  assert.ok(entry.browser==='chromium'||entry.browser==='firefox',entry.browser);
  for(const field of ['case','symptom','observations'] as const)assert.ok(entry[field].trim(),`${entry.file} ${field}`);
  const key=JSON.stringify([entry.browser,entry.file,entry.case,entry.symptom]);
  assert.ok(!seen.has(key),`duplicate entry ${key}`);seen.add(key);
 }
});
