import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHmac } from 'node:crypto';
import { turnCredentials } from '../packages/server/src/turn.js';
import { type Grant } from '../packages/server/src/auth.js';
test('TURN REST credentials bind verified grant expiry and identity', () => {
  const dir=mkdtempSync(`${tmpdir()}/jetbridge-turn-`);
  const previous={secret:process.env.TURN_SECRET_FILE,urls:process.env.TURN_URLS};
  try {
    const grant: Grant = {v:1, iss:'jetbridge-local', aud:'jetbridge-participant', project:'alpha', room:'room', subject:'alice', jti:'test-grant', connection:'test-connection', session:'test-session', endpoint:'alice', actions:['join','publish','subscribe'], incarnation:1, exp:Math.floor(Date.now()/1000)+60};
    delete process.env.TURN_SECRET_FILE;
    assert.deepEqual(turnCredentials(grant),[]);
    writeFileSync(`${dir}/secret`,'test-secret',{mode:0o600});
    process.env.TURN_SECRET_FILE=`${dir}/secret`;
    process.env.TURN_URLS='turn:example.com:3478?transport=udp,turn:example.com:3478?transport=tcp';
    const [ice]=turnCredentials(grant);
    assert.equal(ice.username,`${grant.exp}:alpha:alice:${grant.jti}`);
    assert.equal(ice.credential,createHmac('sha1','test-secret').update(ice.username).digest('base64'));
    assert.equal(ice.urls.length,2);
  } finally {
    for(const [key,value] of [['TURN_SECRET_FILE',previous.secret],['TURN_URLS',previous.urls]]) {
      if(value===undefined) delete process.env[key!]; else process.env[key!]=value;
    }
    rmSync(dir,{recursive:true,force:true});
  }
});
