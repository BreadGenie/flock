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
