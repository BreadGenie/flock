import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {shareSession} from '../scripts/pilot-share-session.js';
test('share publishes only after verification, unshare clears state and closes resources',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'pilot-share-')),file=join(dir,'state');let closed=0;
 try{
  const stop=await shareSession(file,async()=>({origin:'http://127.0.0.1:18085',close:async()=>{closed++}}),async origin=>{assert.equal(origin,'http://127.0.0.1:18085');assert.equal(JSON.parse(await readFile(file,'utf8')).phase,'starting')});
  assert.equal(JSON.parse(await readFile(file,'utf8')).phase,'ready');await stop();await stop();assert.equal(closed,1);await assert.rejects(readFile(file));
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('failed verification rolls back resources and stale state',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'pilot-share-')),file=join(dir,'state');let closed=0;
 try{
  await writeFile(file,JSON.stringify({phase:'ready',origin:'https://stale.invalid'}));
  await assert.rejects(shareSession(file,async()=>({origin:'http://127.0.0.1:18085',close:async()=>{closed++}}),async()=>{throw Error('handshake failed')}),/handshake failed/);
  assert.equal(closed,1);await assert.rejects(readFile(file));
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('failure before a tunnel is assigned removes stale readiness',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'pilot-share-')),file=join(dir,'state');
 try{await writeFile(file,'{"phase":"ready"}');await assert.rejects(shareSession(file,async()=>{throw Error('proxy port occupied')},async()=>{}),/port occupied/);await assert.rejects(readFile(file))}finally{await rm(dir,{recursive:true,force:true})}
});
import {startProxy} from '../scripts/pilot-share-proxy.js';
test('proxy blocks desk, generic API, signup, reset, and non-signal upgrades',async()=>{
 const proxy=startProxy('pilot-room',0);await proxy.listen();
 const address=proxy.server.address();assert.ok(address&&typeof address!=='string');const origin='http://127.0.0.1:'+address.port;
 try{
  for(const path of ['/app','/api/resource/User','/api/method/frappe.client.get','/signup','/update-password','/v1/grants','/api/v2/method/suite.meet.api.internal_sdk.guest_join'])assert.equal((await fetch(origin+path,{method:'POST'})).status,403);
 }finally{await proxy.close()}
});
import http from 'node:http';
test('proxy pins site and origin, secures HTTPS cookies, and bounds login attempts',async()=>{
 let seen: http.IncomingHttpHeaders|undefined;
 const fixture=http.createServer((req,res)=>{seen=req.headers;res.setHeader('set-cookie','sid=fake-session; HttpOnly; Domain=local');res.end('fixture')});
 await new Promise<void>(r=>fixture.listen(0,'127.0.0.1',r));const upstream=fixture.address();assert.ok(upstream&&typeof upstream!=='string');
 const proxy=startProxy('room',0,{suite:upstream.port,call:upstream.port});await proxy.listen();proxy.setOrigin('https://pilot-test.trycloudflare.com');
 const addr=proxy.server.address();assert.ok(addr&&typeof addr!=='string');const origin='http://127.0.0.1:'+addr.port;
 try{
  const response=await fetch(origin+'/login',{headers:{'x-pilot-origin':'https://attacker.invalid','x-forwarded-proto':'http',host:'attacker.invalid'}});
  assert.equal(seen?.host,'suite-jetbridge-pilot.localhost');assert.equal(seen?.['x-pilot-origin'],'https://pilot-test.trycloudflare.com');assert.equal(seen?.['x-forwarded-proto'],'https');
  assert.match(response.headers.get('set-cookie')!,/HttpOnly/);assert.match(response.headers.get('set-cookie')!,/Secure/);assert.match(response.headers.get('set-cookie')!,/SameSite=Lax/);assert.doesNotMatch(response.headers.get('set-cookie')!,/Domain=/);
  for(let i=0;i<10;i++)assert.equal((await fetch(origin+'/api/method/login',{method:'POST'})).status,200);
  assert.equal((await fetch(origin+'/api/method/login',{method:'POST'})).status,429);
 }finally{await proxy.close();await new Promise<void>(r=>fixture.close(()=>r()))}
});
test('Frappe legacy command selectors cannot bypass the endpoint allowlist',async()=>{
 const fixture=http.createServer((req,res)=>res.end('must not reach alternate command'));
 await new Promise<void>(r=>fixture.listen(0,'127.0.0.1',r));const up=fixture.address();assert.ok(up&&typeof up!=='string');
 const proxy=startProxy('room',0,{suite:up.port,call:up.port});await proxy.listen();const addr=proxy.server.address();assert.ok(addr&&typeof addr!=='string');const origin='http://127.0.0.1:'+addr.port;
 try{
  assert.equal((await fetch(origin+'/login?cmd=frappe.client.get')).status,403);
  for(const [type,body] of [['application/json','{"cmd":"frappe.client.get"}'],['application/x-www-form-urlencoded','cmd=frappe.client.get']])assert.equal((await fetch(origin+'/api/method/login',{method:'POST',headers:{'content-type':type},body})).status,403);
 }finally{await proxy.close();await new Promise<void>(r=>fixture.close(()=>r()))}
});
