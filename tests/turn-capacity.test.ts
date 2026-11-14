import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';

test('default TURN capacity fits two ten-person calls and fifty percent allocation reserve',()=>{
 const root=mkdtempSync(join(tmpdir(),'jetbridge-turn-capacity-'));
 try{
  const data=join(root,'data');mkdirSync(data);mkdirSync(join(root,'.dev'));
  // Certificate generation is an external boundary; capacity does not depend on its contents.
  for(const name of ['turn-cert.pem','turn-key.pem'])writeFileSync(join(data,name),'fixture');
  execFileSync(process.execPath,[resolve('scripts/configure-turn.mjs')],{cwd:root,env:{...process.env,JETBRIDGE_DATA_DIR:data}});
  const config=readFileSync(join(root,'.dev/turnserver.conf'),'utf8');
  const value=(name:string)=>Number(config.match(new RegExp('^'+name+'=(\\d+)$','m'))?.[1]);
  // 20 people × two transports × three configured candidate protocols = 120,
  // plus 60 allocations for overlapping teardown/recovery during a loaded run.
  assert.ok(value('total-quota')>=180,'total allocation quota must cover the 180-allocation local qualification budget');
  assert.ok(value('total-quota')<=value('max-port')-value('min-port')+1,'quota must fit the existing UDP relay port pool');
  assert.equal(value('user-quota'),8,'per-credential allocation bound remains unchanged');
 }finally{rmSync(root,{recursive:true,force:true});}
});
