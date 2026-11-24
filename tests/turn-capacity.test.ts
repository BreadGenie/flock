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
  const participants=2*10, peerConnections=3, turnUrls=3;
  const steadyPerCredential=peerConnections*turnUrls;
  const fitsSendRestart=(quota:number)=>steadyPerCredential+turnUrls<=quota;
  assert.equal(fitsSendRestart(8),false,'the old limit cannot cover a split participant and a send restart');
  assert.ok(fitsSendRestart(value('user-quota')),'per-credential quota must cover three PeerConnections and one send restart');
  const aggregateQuota=value('total-quota');
  assert.ok(aggregateQuota>=participants*steadyPerCredential*1.5,'aggregate quota must cover steady state plus fifty percent reserve');
  assert.ok(aggregateQuota<=value('max-port')-value('min-port')+1,'aggregate quota must fit the UDP relay pool');
  assert.ok(aggregateQuota<=value('cli-max-output-sessions'),'the supervisor must be able to list all allocations');
 }finally{rmSync(root,{recursive:true,force:true});}
});
