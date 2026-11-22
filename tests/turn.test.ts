import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs, { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { createHmac } from 'node:crypto';
import { turnAuthority } from '../packages/server/src/turn.js';
import { bootMs } from '../packages/server/src/authority/supervisor.js';
import { type Grant } from '../packages/server/src/auth.js';
test('TURN REST credentials bind verified grant expiry and identity', ({mock}) => {
  const dir=mkdtempSync(`${tmpdir()}/jetbridge-turn-`);
  const previous={secret:process.env.TURN_SECRET_FILE,urls:process.env.TURN_URLS,health:process.env.TURN_HEALTH_FILE};
  try {
    const grant: Grant = {v:1, iss:'jetbridge-local', aud:'jetbridge-participant', project:'alpha', room:'room', subject:'alice', jti:'test-grant', connection:'test-connection', session:'test-session', endpoint:'alice', actions:['join','publish','subscribe'], incarnation:1, exp:Math.floor(Date.now()/1000)+60};
    process.env.TURN_SECRET_FILE=`${dir}/secret`;
    process.env.TURN_URLS='turn:example.com:3478?transport=udp,turn:example.com:3478?transport=tcp';
    process.env.TURN_HEALTH_FILE=`${dir}/health`;
    const turn=turnAuthority();
    assert.equal(turn.available(),false);
    assert.deepEqual(turn.credentials(grant),{iceServers:[],relayUnavailable:true});
    writeFileSync(`${dir}/secret`,'test-secret',{mode:0o600});
    const fields = readFileSync('/proc/self/stat', 'ascii').split(') ').at(-1)!.split(' ');
    const processIdentity = {pid:process.pid, started:fields[19]};
    const heartbeat = (generation:string, boot=bootMs(), alive=true) => {
      const supervisor = alive ? processIdentity : {...processIdentity, started:'0'};
      writeFileSync(`${dir}/health`,JSON.stringify({
        generation, heartbeat:boot, deadline:boot+1000, processes:[processIdentity, supervisor, processIdentity],
      }),{mode:0o600});
    };
    heartbeat('one');
    const ready=turn.credentials(grant);
    assert.ok(!Object.hasOwn(ready,'relayUnavailable'));
    const [ice]=ready.iceServers;
    assert.equal(ice.username,`${grant.exp}:alpha:alice:${grant.jti}`);
    assert.equal(ice.credential,createHmac('sha1','test-secret').update(ice.username).digest('base64'));
    assert.equal(ice.urls.length,2);
    const now=Math.floor(Date.now()/1000);
    const [capped]=turn.credentials({...grant,exp:now+600}).iceServers;
    assert.ok(Number(capped.username.split(':')[0])<=Math.floor(Date.now()/1000)+300);
    heartbeat('one',bootMs()-600);
    assert.equal(turn.available(),true,'a scheduler gap inside the stall bound preserves readiness');
    heartbeat('one',bootMs()-1100);
    assert.deepEqual(turn.credentials(grant),{iceServers:[],relayUnavailable:true});
    heartbeat('two');
    assert.equal(turn.available(),true,'the same gateway can use a newly supervised relay');
    assert.equal(turn.credentials(grant).iceServers.length,1);
    // Lose a process identity during secret read, after the first readiness check.
    const read = fs.readFileSync;
    const secretRead = mock.method(fs,'readFileSync',(...args: Parameters<typeof read>) => {
      if (args[0] === process.env.TURN_SECRET_FILE) heartbeat('two',bootMs(),false);
      return Reflect.apply(read,fs,args);
    });
    syncBuiltinESMExports();
    try {
      assert.deepEqual(turn.credentials(grant),{iceServers:[],relayUnavailable:true});
    } finally {
      secretRead.mock.restore();
      syncBuiltinESMExports();
    }
    assert.equal(turn.available(),false,'a replaced process invalidates even a fresh heartbeat');
    assert.throws(()=>turn.credentials({...grant,exp:now-1}),{code:'authority_expired'});
    delete process.env.TURN_SECRET_FILE;
    assert.deepEqual(turnAuthority().credentials(grant),{iceServers:[]});
  } finally {
    for(const [key,value] of [['TURN_SECRET_FILE',previous.secret],['TURN_URLS',previous.urls],['TURN_HEALTH_FILE',previous.health]]) {
      if(value===undefined) delete process.env[key!]; else process.env[key!]=value;
    }
    rmSync(dir,{recursive:true,force:true});
  }
});
