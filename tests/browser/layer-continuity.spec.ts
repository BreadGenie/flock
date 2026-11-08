import {test,expect} from '@playwright/test';
import {observeReceiveEpochs,sampleInbound,expectMediaProgress} from './progress';

test('spatial upshift refreshes decoder references without replacing healthy media',async({browser})=>{
 test.setTimeout(60000);
 const context=await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
 await observeReceiveEpochs(context);
 const a=await context.newPage(),b=await context.newPage();
 let armed=false,blockedAt=0,keyframeAt=0,affectedId='';const layers:any[]=[];
 try{
  await b.addInitScript(()=>{
   const w=window as any;w.layerDecoders=[];
   const url=URL.createObjectURL(new Blob([`let drop=false;onmessage=e=>{drop=e.data;};onrtctransform=e=>{const t=e.transformer;t.readable.pipeThrough(new TransformStream({transform(frame,c){if(!drop)c.enqueue(frame);}})).pipeTo(t.writable);};`],{type:'text/javascript'}));
   const attached=new WeakSet<RTCRtpReceiver>(),remote=RTCPeerConnection.prototype.setRemoteDescription;
   RTCPeerConnection.prototype.setRemoteDescription=async function(...args){
    await remote.apply(this,args);
    for(const receiver of this.getReceivers())if(receiver.track.kind==='video'&&!attached.has(receiver)){
     const worker=new Worker(url);receiver.transform=new w.RTCRtpScriptTransform(worker);w.layerDecoders.push(worker);attached.add(receiver);
    }
   };
  });
  await b.routeWebSocket('**/signal',socket=>{
   const server=socket.connectToServer();
   server.onMessage(async raw=>{
    const m=JSON.parse(String(raw));
    if(m.event==='consumerLayers'){
     layers.push({at:Date.now(),...m.data});
     if(armed&&!blockedAt&&m.data.producerId===affectedId&&m.data.layers?.spatialLayer>0){
      await b.evaluate(()=>{for(const decoder of (window as any).layerDecoders)decoder.postMessage(true);});
      blockedAt=Date.now();
     }
    }
    socket.send(raw);
   });
   socket.onMessage(async raw=>{
    const m=JSON.parse(String(raw));
    if(blockedAt&&!keyframeAt&&m.method==='requestKeyFrame'){
     keyframeAt=Date.now();
     await b.evaluate(()=>{for(const decoder of (window as any).layerDecoders)decoder.postMessage(false);});
    }
    server.send(raw);
   });
  });
  const room='layer-continuity-'+Date.now();
  for(const [p,subject] of [[a,'a'],[b,'b']] as const){
   await p.goto('http://127.0.0.1:7881');await p.locator('#room').fill(room);await p.locator('#subject').fill(subject);
   await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');await p.locator('#mic').click();
  }
  await a.locator('#camera').click();
  await expect.poll(async()=>(await a.evaluate(async()=>(window as any).jetbridge.mediaInventory())).producers.some((p:any)=>p.kind==='video')).toBe(true);
  affectedId=(await a.evaluate(async()=>(window as any).jetbridge.mediaInventory())).producers.find((p:any)=>p.kind==='video').id;
  await b.evaluate(async id=>(window as any).jetbridge.setReceiverDemand(1,{visible:[{producerId:id,spatialLayer:0,temporalLayer:2}],pins:[]}),affectedId);
  await expect.poll(async()=>(await b.evaluate(async()=>(window as any).jetbridge.mediaInventory())).consumers.find((c:any)=>c.producerId===affectedId)?.currentLayers?.spatialLayer).toBe(0);
  await expect.poll(async()=>(await sampleInbound(b)).find((r:any)=>r.producerId===affectedId)?.framesDecoded??0).toBeGreaterThan(0);
  const before=await sampleInbound(b),reverse=await sampleInbound(a),video=before.find((r:any)=>r.producerId===affectedId);
  armed=true;
  await b.evaluate(async id=>(window as any).jetbridge.setPins([{producerId:id,spatialLayer:2,temporalLayer:2}]),affectedId);
  await expect.poll(()=>blockedAt,{timeout:8000}).toBeGreaterThan(0);
  await expect.poll(()=>keyframeAt,{timeout:8000}).toBeGreaterThan(0);
  const delayMs=keyframeAt-blockedAt;
  console.log('LAYER_CONTINUITY_PROOF',JSON.stringify({blockedAt,keyframeAt,delayMs,layers}));
  expect(delayMs).toBeLessThan(1000);
  await expect.poll(async()=>(await sampleInbound(b)).find((r:any)=>r.producerId===affectedId)?.framesDecoded??0,{timeout:1000}).toBeGreaterThan(video.framesDecoded);
  const after=await sampleInbound(b),reverseAfter=await sampleInbound(a);
  for(const old of before)expectMediaProgress(old,after.find((r:any)=>r.producerId===old.producerId));
  for(const old of reverse)expectMediaProgress(old,reverseAfter.find((r:any)=>r.producerId===old.producerId));
  expect((await b.evaluate(async()=>(window as any).jetbridge.mediaInventory())).consumers.find((c:any)=>c.producerId===affectedId).id).toBe(video.consumerId);
 }catch(error){console.log('LAYER_CONTINUITY_TRACE',JSON.stringify({armed,blockedAt,keyframeAt,layers,inventory:await b.evaluate(async()=>(window as any).jetbridge.mediaInventory())}));throw error;}finally{await context.close();}
});
