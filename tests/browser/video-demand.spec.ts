import {test,expect} from '@playwright/test';
test('hidden camera keeps base upload and a pin restores full demand through the packed SDK',async({browser})=>{
 const {start}=await import('../../packages/server/dist/index.js');const {readFileSync}=await import('node:fs');
 process.env.TURN_SECRET_FILE=process.cwd()+"/.dev/data/turn-secret";process.env.TURN_URLS="turn:127.0.0.1:3478?transport=udp";
 const app=await start({port:7869,rtcPort:50269});const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 const context=await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
 await context.addInitScript(()=>{const Native=window.RTCPeerConnection;(window as any).testConnections=[];window.RTCPeerConnection=class extends Native{constructor(...args:ConstructorParameters<typeof RTCPeerConnection>){super(...args);(window as any).testConnections.push(this);}};});
 const a=await context.newPage(),b=await context.newPage();
 try{
  // RTP report ordering is unspecified. Preserve real counters while placing a
  // non-advancing encoding first, so the test does not depend on random SSRCs.
  const previous=new Map<string,number[]>();
  await a.routeWebSocket('**/signal',socket=>{const server=socket.connectToServer();server.onMessage(raw=>{const m=JSON.parse(String(raw));for(const p of m.result?.producers??[]){if(!p.stats)continue;const old=previous.get(p.id),values=p.stats.map((s:any)=>s.packetsReceived);previous.set(p.id,values);if(old)p.stats=p.stats.map((s:any,i:number)=>({s,delta:values[i]-old[i]})).sort((a:any,b:any)=>a.delta-b.delta).map((v:any)=>v.s);}socket.send(JSON.stringify(m));});});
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
  expect(await b.evaluate((id)=>(window as any).jetbridge.getPublications().some((p:any)=>p.id===id&&p.kind==='video'&&p.source==='camera'),id)).toBe(true);
  const retainedLayer=await b.evaluate(async(id)=>{
    const visible=[{producerId:id,spatialLayer:0,temporalLayer:2}];
    const pending=(window as any).jetbridge.setReceiverDemand(1,{visible});
    visible[0].spatialLayer=2;await pending;
    await (window as any).jetbridge.setPins([]);
    return (await (window as any).jetbridge.mediaInventory()).consumers.find((c:any)=>c.producerId===id).preferredLayers.spatialLayer;
  },id);
  expect(retainedLayer).toBe(0);

  const encodings=()=>a.evaluate(()=>(window as any).testConnections.flatMap((p:RTCPeerConnection)=>p.getSenders()).filter((s:RTCRtpSender)=>s.track?.kind==='video').flatMap((s:RTCRtpSender)=>s.getParameters().encodings).map((e:RTCRtpEncodingParameters)=>({active:e.active,scale:e.scaleResolutionDownBy,rid:e.rid})));
  expect(await encodings()).toHaveLength(3);
  const began=Date.now();await b.evaluate(async()=>(window as any).jetbridge.setReceiverDemand(3,{visible:[]}));
  await expect.poll(async()=>(await b.evaluate(async()=>(window as any).jetbridge.mediaInventory())).consumers.length).toBe(0);
  expect(await b.evaluate((id)=>(window as any).jetbridge.getPublications().some((p:any)=>p.id===id),id)).toBe(true);
  await expect.poll(async()=>(await encodings()).filter((e:any)=>e.active).length,{timeout:5000}).toBe(1);
  const downshiftObservedMs=Date.now()-began;
  const sourceStats=()=>a.evaluate(async()=>{
    const senders=(window as any).testConnections.flatMap((p:RTCPeerConnection)=>p.getSenders()).filter((s:RTCRtpSender)=>s.track?.kind==='video');
    return (await Promise.all(senders.map(async(s:RTCRtpSender)=>{const report=await s.getStats();return [...report.values()].filter((r:any)=>r.type==='outbound-rtp'&&(r.kind??r.mediaType)==='video'&&!/rtx$/i.test(report.get(r.codecId)?.mimeType??'')).map((r:any)=>({rid:r.rid,ssrc:r.ssrc,bytes:r.bytesSent,frames:r.framesEncoded,width:r.frameWidth,height:r.frameHeight}));}))).flat();
  });
  const uploadBefore=await sourceStats();await a.waitForTimeout(1200);const uploadAfter=await sourceStats();
  expect(uploadBefore).toHaveLength(3);expect(uploadAfter).toHaveLength(3);
  let advancing=0;
  for(const before of uploadBefore){
    const after=uploadAfter.find((r:any)=>r.ssrc===before.ssrc);expect(after).toBeTruthy();
    if(after.bytes>before.bytes){advancing++;expect(after.frames).toBeGreaterThan(before.frames);}
    else {expect(after.bytes).toBe(before.bytes);expect(after.frames).toBe(before.frames);}
  }
  expect(advancing).toBe(1);
  console.log('BASE_ONLY_UPLOAD',JSON.stringify({before:uploadBefore,after:uploadAfter}));
  await a.waitForTimeout(6500);
  const hiddenReport=JSON.parse(await a.evaluate(async()=>(window as any).jetbridge.exportDiagnostics()));
  expect(hiddenReport.recovery.filter((r:any)=>r.action==='replace_track')).toHaveLength(0);
  console.log('LAYER_DOWNSHIFT_MS',downshiftObservedMs,JSON.stringify(await encodings()));
  await b.evaluate(async(id)=>(window as any).jetbridge.setPins([{producerId:id,spatialLayer:2,temporalLayer:2}]),id);
  await expect.poll(async()=>(await encodings()).filter((e:any)=>e.active).length).toBe(3);
  await expect.poll(async()=>(await sample()).some((s:any)=>s.producerId===id&&s.framesDecoded>0)).toBe(true);
  console.log('PIN_LAYERS',JSON.stringify(await b.evaluate(async()=>(window as any).jetbridge.mediaInventory())));
  await a.evaluate(async()=>(window as any).jetbridge.unpublish('camera'));
  await expect.poll(()=>b.evaluate((id)=>(window as any).jetbridge.getPublications().some((p:any)=>p.id===id),id)).toBe(false);
 }finally{await context.close();await app.close();}
});
