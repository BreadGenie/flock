import {test,expect} from '@playwright/test';
test('hidden camera keeps base upload and a pin restores full demand through the packed SDK',async({browser})=>{
 const {start}=await import('../../packages/server/dist/index.js');const {readFileSync}=await import('node:fs');
 const app=await start({port:7869,rtcPort:50269});const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 const context=await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
 await context.addInitScript(()=>{const Native=window.RTCPeerConnection;(window as any).testConnections=[];window.RTCPeerConnection=class extends Native{constructor(...args:ConstructorParameters<typeof RTCPeerConnection>){super(...args);(window as any).testConnections.push(this);}};});
 const a=await context.newPage(),b=await context.newPage();
 try{
  const room='video-demand-'+Date.now();
  for(const [p,subject] of [[a,'a'],[b,'b']] as const){
   await p.route('**/config',r=>r.fulfill({json:{signaling:'ws://127.0.0.1:7869/signal'}}));
   await p.route('**/join-token',async r=>{const response=await fetch('http://127.0.0.1:7869/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:r.request().postData()});await r.fulfill({status:response.status,contentType:'application/json',body:await response.text()});});
   await p.goto('http://127.0.0.1:7881');await p.locator('#room').fill(room);await p.locator('#subject').fill(subject);await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');
  }
  await a.locator('#camera').click();
  const sample=()=>b.evaluate(async()=>(window as any).jetbridge.inboundStats());
  await expect.poll(async()=>(await sample()).some((s:any)=>s.framesDecoded>0)).toBe(true);
  const id=(await sample())[0].producerId;
  const encodings=()=>a.evaluate(()=>(window as any).testConnections.flatMap((p:RTCPeerConnection)=>p.getSenders()).filter((s:RTCRtpSender)=>s.track?.kind==='video').flatMap((s:RTCRtpSender)=>s.getParameters().encodings).map((e:RTCRtpEncodingParameters)=>({active:e.active,scale:e.scaleResolutionDownBy})));
  expect(await encodings()).toHaveLength(3);
  const began=Date.now();await b.evaluate(async()=>(window as any).jetbridge.setReceiverDemand(1,{visible:[]}));
  await expect.poll(async()=>(await b.evaluate(async()=>(window as any).jetbridge.mediaInventory())).consumers.length).toBe(0);
  await expect.poll(async()=>(await encodings()).filter((e:any)=>e.active).length,{timeout:5000}).toBe(1);
  console.log('LAYER_DOWNSHIFT_MS',Date.now()-began,JSON.stringify(await encodings()));
  await b.evaluate(async(id)=>(window as any).jetbridge.setPins([{producerId:id,spatialLayer:2,temporalLayer:2}]),id);
  await expect.poll(async()=>(await encodings()).filter((e:any)=>e.active).length).toBe(3);
  await expect.poll(async()=>(await sample()).some((s:any)=>s.producerId===id&&s.framesDecoded>0)).toBe(true);
  console.log('PIN_LAYERS',JSON.stringify(await b.evaluate(async()=>(window as any).jetbridge.mediaInventory())));
 }finally{await context.close();await app.close();}
});
