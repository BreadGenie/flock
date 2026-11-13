import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
test('host, three members and two guests: fenced lobby, admission, denial and live cohost',async({browser})=>{
 test.setTimeout(120000);
 const {secret}=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8'));
 const room='browser-lobby-'+Date.now(),context=await browser.newContext(),pages:Page[]=[];
 const snap=(p:Page)=>p.evaluate(()=>(window as any).jetbridge.getSnapshot());
 async function join(subject:string,role:string){
  const response=await fetch('http://127.0.0.1:7880/v1/grants',{method:'POST',headers:{authorization:'Bearer '+secret},body:JSON.stringify({room,subject,role,display_name:subject,...role==='host'?{meeting_type:'restricted'}:{}})});
  const grant=await response.json();expect(response.ok,grant.code).toBe(true);
  const p=await context.newPage();pages.push(p);await p.goto('http://127.0.0.1:7892');
  await p.evaluate(grant=>{const w=window as any;w.joinError=undefined;w.joining=w.jetbridge.join('ws://127.0.0.1:7880/signal',grant).catch((e:any)=>{w.joinError=e.code});},grant);
  await expect.poll(async()=>(await snap(p)).admission?.status).toBe(role==='host'?'admitted':'waiting');return p;
 }
 try{
  const host=await join('host','host');await expect.poll(async()=>(await snap(host)).state).toBe('joined');
  const waiters=[];for(const [subject,role] of [['member1','member'],['member2','member'],['member3','member'],['visitor1','guest'],['visitor2','guest']])waiters.push(await join(subject,role));
  const entries=await host.evaluate(()=>(window as any).jetbridge.lobbySnapshot());expect(entries.waiting).toHaveLength(5);
  const denied=entries.waiting.find((e:any)=>e.subject==='visitor2');
  await host.evaluate(e=>(window as any).jetbridge.decideLobby('deny',[e]),denied);
  await expect.poll(()=>waiters[4].evaluate(()=>(window as any).joinError)).toBe('lobby_denied');
  const stale=await host.evaluate(async e=>{try{await (window as any).jetbridge.decideLobby('admit',[e]);return 'accepted'}catch(error:any){return error.code}},denied);expect(stale).toBe('stale_lobby');
  await host.evaluate(()=>(window as any).jetbridge.admitAll());
  for(const p of waiters.slice(0,4))await expect.poll(async()=>(await snap(p)).state).toBe('joined');
  const guestAction=await waiters[3].evaluate(async()=>{try{await (window as any).jetbridge.moderateParticipant('host','ban_subject');return 'accepted'}catch(e:any){return e.code}});expect(guestAction).toBe('action_denied');
  await host.evaluate(()=>(window as any).jetbridge.setRole('member1','cohost'));
  await expect.poll(async()=>(await snap(waiters[0])).admission?.role).toBe('cohost');
  const replacement=await join('visitor3','guest');await waiters[0].evaluate(()=>(window as any).jetbridge.admitAll());await expect.poll(async()=>(await snap(replacement)).state).toBe('joined');
  const active=[host,...waiters.slice(0,4),replacement];
  for(const p of active)await p.evaluate(async()=>{await (window as any).jetbridge.setSource('mic',true);await (window as any).jetbridge.setSource('camera',true)});
  for(const p of active)await expect.poll(()=>p.evaluate(async()=>{const rows=await (window as any).jetbridge.inboundStats();return rows.filter((r:any)=>r.kind==='video'&&r.framesDecoded>0).length}),{timeout:15000}).toBe(5);
  console.log('GUESTS_LOBBY_BROWSER',JSON.stringify({browser:browser.browserType().name(),participants:active.length,decodedRemoteCameras:5,denied:'terminal',stale:'rejected',promotion:'live'}));
 }finally{for(const p of pages)await p.evaluate(()=>(window as any).jetbridge.leave()).catch(()=>{});await context.close();}
});
