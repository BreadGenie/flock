import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {writeFileSync,unlinkSync} from 'node:fs';

test('dev control readiness refuses unapplied app changes and start reconciles them', {timeout:120000},()=>{
 const probe='apps/jetbridge_control/jetbridge_control/group_readiness_probe.py';
 execFileSync('./scripts/control-bench.sh',['start']);
 assert.equal(spawnSync('./scripts/control-bench.sh',['check']).status,0);
 try {
  writeFileSync(probe,'# readiness probe\n');
  const stale=spawnSync('./scripts/control-bench.sh',['check'],{encoding:'utf8'});
  assert.equal(stale.status,1);
  assert.match(stale.stdout+stale.stderr,/migrat|stale/i);
  execFileSync('./scripts/control-bench.sh',['start']);
  assert.equal(spawnSync('./scripts/control-bench.sh',['check']).status,0);
 } finally {unlinkSync(probe);execFileSync('./scripts/control-bench.sh',['start']);}
});
