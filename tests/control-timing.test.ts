import {nodeControl} from './fixtures/node-control.js';
const fixture=await nodeControl(import.meta.url);
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('private control reports transaction and project-lock durations without changing its result',async()=>{
 const fleet=readFileSync(fixture.directory+'/fleet-secret','utf8').trim();
 const backend=fixture.alpha.secret;
 const response=await fetch(fixture.url+'/internal/v1/issue-grant',{method:'POST',headers:{authorization:`Bearer ${fleet}`,'x-jetbridge-protocol':'1','content-type':'application/json'},body:JSON.stringify({backend_authorization:`Bearer ${backend}`,request:{room:'timing-'+Date.now(),subject:'timing'}})});
 assert.equal(response.status,200);
 assert.ok((await response.json()).token);
 const timing=response.headers.get('server-timing');
 assert.match(timing??'',/control;dur=\d+\.\d+/);
 assert.match(timing??'',/project_lock;dur=\d+\.\d+/);
});
