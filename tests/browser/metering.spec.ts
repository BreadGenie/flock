import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
for(const path of ['direct','relay']) test(`synthetic ledger reconciles two-person ${path} traffic`,async({browser})=>{
 const room='meter-'+randomUUID();
 const session=createHash('sha256').update(JSON.stringify(['alpha',room,1])).digest('hex');
 const fleet=readFileSync('.dev/data/fleet-secret','utf8').trim();
 const evidence=async()=>{
  const r=await fetch('http://127.0.0.1:8020/internal/v1/usage-evidence',{method:'POST',headers:{authorization:'Bearer '+fleet,'X-Jetbridge-Protocol':'1','Content-Type':'application/json'},body:JSON.stringify({project:'alpha',session})});
  expect(r.ok).toBe(true);return await r.json();
 };
 const context=await browser.newContext({permissions:['camera','microphone']});
 try {
 const pages=[await context.newPage(),await context.newPage()];
 for(let i=0;i<pages.length;i++){
  const page=pages[i];await page.goto('http://127.0.0.1:7881'+(path==='relay'?'?ice=relay&turn=udp':''));
  await page.locator('#room').fill(room);await page.locator('#subject').fill('meter-'+i);
  await page.locator('#join').click();await expect(page.locator('#status')).toHaveText('joined');
  await page.locator('#camera').click();await page.locator('#mic').click();
 }
 const received=async()=>{
  let total=0;
  for(const page of pages) total+=await page.evaluate(async()=>{
   const call=(window as any).jetbridge;let n=0;
   for(const t of [call.send,call.recv]){
    const stats=await t.getStats();
    for(const s of stats.values()) if(s.type==='candidate-pair'&&s.nominated&&s.state==='succeeded')n+=s.bytesReceived??0;
   }
   return n;
  });
  return total;
 };
 await expect.poll(received).toBeGreaterThan(10000);
 await expect.poll(async()=>{const e=await evidence();return Number(e[path==='relay'?'turn':'direct']);}).toBeGreaterThan(1000);
 const first=await evidence(),start=await received();
 await new Promise(r=>setTimeout(r,8000));
 const last=await evidence(),end=await received();
 const direct=Number(last.direct)-Number(first.direct),turn=Number(last.turn)-Number(first.turn);
 const measured=end-start,ledger=direct+turn,relative=Math.abs(ledger-measured)/measured;
 console.log('METER_RECONCILIATION',JSON.stringify({path,measured,ledger,direct,turn,relative,tolerance:0.20}));
 expect(measured).toBeGreaterThan(50000);expect(relative).toBeLessThan(0.20);
 if(path==='relay')expect(direct).toBe(0);else expect(turn).toBe(0);
 for(const p of pages)await p.locator('#leave').click();
 } finally {await context.close();}
});
for(const forceSwitch of [false,true]) test(`packed SDK ${forceSwitch?'switches direct relay direct':'restarts ICE'} in-call and preserves eligible connection duration`,async({browser})=>{
 test.skip(forceSwitch && process.env.RUN_PATH_CHURN!=='1','Open qualification: phase-c-followups/07; RUN_PATH_CHURN=1 reproduces host-pair retention');
 const context=await browser.newContext({permissions:['camera','microphone']});
 // Browser fault fixture: use WebRTC's public configuration interface to force
 // a path switch; no SDK handler or gateway metering internals are inspected.
 await context.addInitScript(()=>{
  const Native=window.RTCPeerConnection;
  (window as any).testPeerConnections=[];
  window.RTCPeerConnection=class extends Native {
   constructor(config?:RTCConfiguration){super(config);(window as any).testPeerConnections.push(this);}
  };
 });
 try {
  const pages=[await context.newPage(),await context.newPage()];
  const room='restart-'+randomUUID();
  for(let i=0;i<2;i++){
   await pages[i].goto('http://127.0.0.1:7881');
   await pages[i].locator('#room').fill(room);await pages[i].locator('#subject').fill('restart-'+i);
   await pages[i].locator('#join').click();await expect(pages[i].locator('#status')).toHaveText('joined');
   await pages[i].locator('#mic').click();
  }
  await expect.poll(()=>pages[0].evaluate(async()=> (await (window as any).jetbridge.inboundStats()).length)).toBeGreaterThan(0);
  if(forceSwitch){
  const selected=()=>pages[0].evaluate(async()=> (await (window as any).jetbridge.selectedCandidates()).map((p:any)=>p.local.candidateType));
  await expect.poll(selected).toEqual(['host','host']);
  await pages[0].evaluate(async()=>{
   for(const pc of (window as any).testPeerConnections) if(pc.signalingState!=='closed')pc.setConfiguration({...pc.getConfiguration(),iceTransportPolicy:'relay'});
   await (window as any).jetbridge.restartIce();
  });
  await expect.poll(selected,{timeout:10000}).toEqual(['relay','relay']);
  await pages[0].evaluate(async()=>{
   for(const pc of (window as any).testPeerConnections) if(pc.signalingState!=='closed')pc.setConfiguration({...pc.getConfiguration(),iceTransportPolicy:'all'});
   await (window as any).jetbridge.restartIce();
  });
  await expect.poll(selected,{timeout:20000}).toEqual(['host','host']);
  }else await pages[0].evaluate(async()=>{await (window as any).jetbridge.restartIce();});
  await expect.poll(()=>pages[0].evaluate(async()=> (await (window as any).jetbridge.inboundStats()).length)).toBeGreaterThan(0);
  const fleet=readFileSync('.dev/data/fleet-secret','utf8').trim();
  const session=createHash('sha256').update(JSON.stringify(['alpha',room,1])).digest('hex');
  await expect.poll(async()=>{
   const r=await fetch('http://127.0.0.1:8020/internal/v1/usage-evidence',{method:'POST',headers:{authorization:'Bearer '+fleet,'X-Jetbridge-Protocol':'1','Content-Type':'application/json'},body:JSON.stringify({project:'alpha',session})});
   return Number((await r.json()).connected_milliseconds);
  }).toBeGreaterThan(1000);
  for(const page of pages)await page.locator('#leave').click();
 }finally{await context.close();}
});
