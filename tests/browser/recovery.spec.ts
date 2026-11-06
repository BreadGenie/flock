import {test,expect} from '@playwright/test';
test('fresh-grant recovery restores both audio directions without a mic toggle',async({browser})=>{
 const context=await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
 const pages=[await context.newPage(),await context.newPage()];let grants=0;
 await pages[0].route('**/join-token',route=>{grants++;return grants===2?route.fulfill({status:503,json:{message:'Injected lost first fresh-grant response'}}):route.continue();});
 let disconnect:()=>void=()=>{};
 await pages[0].routeWebSocket('**/signal',socket=>{const server=socket.connectToServer();disconnect=()=>{server.close();socket.close({code:1001,reason:'Owned signaling fault'});};});
 let held=false;let release:()=>void=()=>{};
 await pages[1].routeWebSocket('**/signal',socket=>{
  const server=socket.connectToServer();const consumes=new Set<number>();
  socket.onMessage(raw=>{const m=JSON.parse(String(raw));if(m.method==='consume')consumes.add(m.id);server.send(raw);});
  server.onMessage(raw=>{const m=JSON.parse(String(raw));if(consumes.has(m.id)&&!held){held=true;release=()=>socket.send(raw);}else socket.send(raw);});
 });
 try{
  const room='recovery-'+Date.now();
  for(const [i,p] of pages.entries()){
   await p.goto('http://127.0.0.1:7881?recovery=1');await p.locator('#room').fill(room);await p.locator('#subject').fill('p'+i);await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');await p.locator('#mic').click();await p.locator('#camera').click();
  }
  const progressing=async()=>{for(const p of pages){const sample=()=>p.evaluate(async()=> (window as any).jetbridge.inboundStats());await expect.poll(async()=> (await sample()).filter((s:any)=>s.bytesReceived>0 && (s.kind!=="video" || s.framesDecoded>0)).length).toBe(2);const before=await sample();await expect.poll(async()=>{const after=await sample();return before.every((s:any)=>after.some((v:any)=>v.producerId===s.producerId&&v.bytesReceived>s.bytesReceived&&(v.kind!=="video"||v.framesDecoded>s.framesDecoded)&&(typeof s.totalAudioEnergy!=="number"||v.totalAudioEnergy>s.totalAudioEnergy)));}).toBe(true);}};
  if(browser.browserType().name()==='chromium'){
   await pages[0].evaluate(()=>{const original=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);(window as any).screenCaptures=0;navigator.mediaDevices.getDisplayMedia=async options=>{(window as any).screenCaptures++;return original(options);};});
   await pages[0].locator('#screen').click();
  }
  await expect.poll(()=>held).toBe(true);disconnect();
  await expect(pages[0].locator('#status')).toHaveText('joined');release();await progressing();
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
 }finally{await context.close();}
});
