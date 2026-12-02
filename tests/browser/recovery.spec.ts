import {test,expect,type Page} from '@playwright/test';
import {observeJoins,joinObservations,joinNetworkObservations} from './join-observations';
import {cleanupControl} from './cleanup-control';
const variants=process.env.RECOVERY_CONTROL_BURST===undefined?[false,true]:[process.env.RECOVERY_CONTROL_BURST==='1'];
for(let iteration=0;iteration<Number(process.env.RECOVERY_LOOP??1);iteration++)for(const cleanupBurst of variants)test((process.env.RECOVERY_LOOP?'recovery iteration '+iteration+': ':'')+'fresh-grant recovery restores both audio directions without a mic toggle'+(cleanupBurst?' during bulk gateway cleanup':''),async({browser})=>{
 const context=await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
 const pages:Page[]=[];let grants=0,disconnectAt=0,joinedObservedAt=0,closingContext=false;const grantEvents:any[]=[];
 let control:Awaited<ReturnType<typeof cleanupControl>>|undefined;
 let disconnect:()=>void=()=>{},held=false,release:()=>void=()=>{};
 try{
 await observeJoins(context);pages.push(await context.newPage(),await context.newPage());
 if(cleanupBurst){
  control=await cleanupControl();
  for(const page of pages)await page.route('**/config',route=>route.fulfill({json:{signaling:control!.signaling}}));
  await pages[1].route('**/join-token',async route=>{const r=await control!.grant(route.request().postDataJSON());if(!closingContext)await route.fulfill({status:r.status,contentType:'application/json',body:r.body});});
 }
 await pages[0].route('**/join-token',async route=>{
  const ordinal=++grants;grantEvents.push({at:Date.now(),event:'request',grant:ordinal,injected:ordinal===2});
  if(ordinal===2)return route.fulfill({status:503,json:{message:'Injected lost first fresh-grant response'}});
  const delay=ordinal===3?Number(process.env.RECOVERY_GRANT_DELAY_MS??0):0;
  if(control){const r=await control.grant(route.request().postDataJSON());if(delay)await new Promise(r=>setTimeout(r,delay));if(!closingContext)return route.fulfill({status:r.status,contentType:'application/json',body:r.body});return;}
  if(delay){const response=await route.fetch();await new Promise(r=>setTimeout(r,delay));if(!closingContext)return route.fulfill({response});return;}
  return route.continue();
 });
 pages[0].on('response',response=>{if(response.url().endsWith('/join-token'))grantEvents.push({at:Date.now(),event:'response',status:response.status()});});
 await pages[0].routeWebSocket('**/signal',socket=>{const server=socket.connectToServer();disconnect=()=>{server.close({code:4008,reason:'Owned signaling fault'});socket.close({code:4008,reason:'Owned signaling fault'});};});
 await pages[1].routeWebSocket('**/signal',socket=>{
  const server=socket.connectToServer();const consumes=new Set<number>();
  socket.onMessage(raw=>{if(closingContext)return;const m=JSON.parse(String(raw));if(m.method==='consume')consumes.add(m.id);server.send(raw);});
  server.onMessage(raw=>{if(closingContext)return;const m=JSON.parse(String(raw));if(consumes.has(m.id)&&!held){held=true;release=()=>socket.send(raw);}else socket.send(raw);});
 });
  const room='recovery-'+Date.now();
  for(const [i,p] of pages.entries()){
   await p.goto('http://127.0.0.1:7881?recovery=1');await p.locator('#room').fill(room);await p.locator('#subject').fill('p'+i);await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');
  }
  // No publication can block initial join preparation. The owned held consume
  // is a later subscription, independent of the peer's three-second join timer.
  for(const page of pages){await page.locator('#mic').click();await page.locator('#camera').click();}
  const progressing=async()=>{for(const p of pages){const sample=()=>p.evaluate(async()=> (window as any).jetbridge.inboundStats());await expect.poll(async()=> (await sample()).filter((s:any)=>s.bytesReceived>0 && (s.kind!=="video" || s.framesDecoded>0)).length).toBe(2);const before=await sample();await expect.poll(async()=>{const after=await sample();return before.every((s:any)=>after.some((v:any)=>v.producerId===s.producerId&&v.bytesReceived>s.bytesReceived&&(v.kind!=="video"||v.framesDecoded>s.framesDecoded)&&(typeof s.totalAudioEnergy!=="number"||v.totalAudioEnergy>s.totalAudioEnergy)));}).toBe(true);}};
  if(browser.browserType().name()==='chromium'){
   await pages[0].evaluate(()=>{const original=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);(window as any).screenCaptures=0;navigator.mediaDevices.getDisplayMedia=async options=>{(window as any).screenCaptures++;return original(options);};});
   await pages[0].locator('#screen').click();
  }
  if(control)await expect.poll(async()=>(await pages[0].evaluate(async()=>(window as any).jetbridge.inboundStats())).filter((s:any)=>s.bytesReceived>0&&(s.kind!=='video'||s.framesDecoded>0)).length).toBe(2);
  await expect.poll(()=>held).toBe(true);disconnectAt=Date.now();if(control)void control.begin();disconnect();
  await expect(pages[0].locator('#status')).toHaveText('joined');joinedObservedAt=Date.now();release();await progressing();
  expect(grants).toBeGreaterThanOrEqual(3);
  if(browser.browserType().name()==='chromium')expect(await pages[0].evaluate(()=>(window as any).screenCaptures)).toBe(1);
  for(const [i,p] of pages.entries()){
   await expect(p.locator('#status')).toHaveText('joined');
   const mine=await p.evaluate(async()=> (window as any).jetbridge.mediaInventory());
   const peer=await pages[1-i].evaluate(async()=> (window as any).jetbridge.mediaInventory());
   expect(mine.consumers.map((c:any)=>c.producerId).sort()).toEqual(peer.producers.map((p:any)=>p.id).sort());
   const stats=await p.evaluate(async()=> (window as any).jetbridge.inboundStats());
   expect(stats.map((s:any)=>s.producerId).sort()).toEqual(peer.producers.map((p:any)=>p.id).sort());
  }
  const observations=await joinNetworkObservations(pages[0]);
  const closed=observations.browser.states.find((s:any)=>s.at>=disconnectAt&&s.status==='closed');
  const fresh=closed&&observations.browser.states.find((s:any)=>s.at>=closed.at&&s.status==='joined');
  expect(fresh,'A fresh joined transition must follow the owned disconnect').toBeTruthy();
  expect(fresh.at-disconnectAt).toBeLessThan(5000);
  console.log('RECOVERY_PROOF',JSON.stringify({disconnectAt,joinedObservedAt,freshJoinedMs:fresh.at-disconnectAt,grants,grantEvents,cleanup:control?.state(),observations}));
 }catch(error){console.log('RECOVERY_FAILURE',JSON.stringify({disconnectAt,joinedObservedAt,grants,grantEvents,cleanup:control?.state(),held,observations:await Promise.all(pages.map(joinObservations))}));throw error;}
 finally{closingContext=true;try{await context.close();}finally{await control?.close();}}
});
