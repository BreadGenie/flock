import {test,expect} from '@playwright/test';
import {progressUntil} from './progress';

test('encoded-frame loss stops decode while RTP advances; owned keyframe restores the same Consumer',async({browser})=>{
 const context=await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
 const a=await context.newPage(),b=await context.newPage();
 let keyframes=0,lossArmed=false;let releaseKeyframe:()=>void=()=>{};
 const startupRequests=new Set<number>();let startupReplyAt=0;
 const allowKeyframe=new Promise<void>(resolve=>{releaseKeyframe=resolve;});
 try{
  await b.addInitScript(()=>{
   const w=window as any;w.decoders=[];
   const url=URL.createObjectURL(new Blob([`let drop=false;onmessage=e=>{drop=e.data;};onrtctransform=e=>{const t=e.transformer;t.readable.pipeThrough(new TransformStream({transform(frame,controller){if(!drop)controller.enqueue(frame);}})).pipeTo(t.writable);};`],{type:'text/javascript'}));
   const attached=new WeakSet();
   const remote=RTCPeerConnection.prototype.setRemoteDescription;
   RTCPeerConnection.prototype.setRemoteDescription=async function(...args){
    await remote.apply(this,args);
    for(const r of this.getReceivers())if(r.track.kind==='video'&&!attached.has(r)){
      const worker=new Worker(url);r.transform=new w.RTCRtpScriptTransform(worker);w.decoders.push(worker);attached.add(r);
    }
   };
  });
  await b.routeWebSocket('**/signal',socket=>{const server=socket.connectToServer();server.onMessage(raw=>{const m=JSON.parse(String(raw));if(startupRequests.delete(m.id))startupReplyAt=Date.now();socket.send(raw);});socket.onMessage(async raw=>{const m=JSON.parse(String(raw));if(!lossArmed&&m.method==='requestKeyFrame')startupRequests.add(m.id);if(lossArmed&&m.method==='requestKeyFrame'){keyframes++;await allowKeyframe;await b.evaluate(()=>{for(const w of (window as any).decoders)w.postMessage(false);});}server.send(raw);});});
  const room='decode-stall-'+Date.now();
  for(const [p,subject] of [[a,'a'],[b,'b']] as const){await p.goto('http://127.0.0.1:7881');await p.locator('#room').fill(room);await p.locator('#subject').fill(subject);await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');await p.locator('#mic').click();await p.locator('#camera').click();}
  const sample=(p:typeof a)=>p.evaluate(async()=> (window as any).jetbridge.inboundStats());
  await expect.poll(async()=> (await sample(b)).filter((s:any)=>s.bytesReceived>0&&(s.kind!=='video'||s.framesDecoded>0)).length).toBe(2);
  await expect.poll(async()=> (await sample(a)).filter((s:any)=>s.bytesReceived>0&&(s.kind!=='video'||s.framesDecoded>0)).length).toBe(2);
  const video=(await sample(b)).find((s:any)=>s.kind==='video');
  expect(await b.evaluate(()=>(window as any).decoders.length)).toBeGreaterThan(0);
  await expect.poll(async()=>(await b.evaluate(async()=>(window as any).jetbridge.mediaInventory())).consumers.find((c:any)=>c.id===video.consumerId)?.currentLayers?.spatialLayer??0).toBeGreaterThan(0);
  await expect.poll(()=>startupReplyAt>0&&startupRequests.size===0&&Date.now()-startupReplyAt>=550,{timeout:5000,intervals:[25]}).toBe(true);
  const unaffected=async()=>{const x=await sample(a),y=(await sample(b)).filter((s:any)=>s.producerId!==video.producerId);await b.waitForTimeout(1000);for(const [p,old] of [[a,x],[b,y]] as const){const next=await sample(p);expect(old).toHaveLength(p===a?2:1);for(const r of old){const v=next.find((s:any)=>s.producerId===r.producerId);expect(v.consumerId).toBe(r.consumerId);expect(v.bytesReceived).toBeGreaterThan(r.bytesReceived);if(r.kind==='video')expect(v.framesDecoded).toBeGreaterThan(r.framesDecoded);}}};
  lossArmed=true;await b.evaluate(()=>{for(const w of (window as any).decoders)w.postMessage(true);});const start=Date.now();
  await b.evaluate(async id=>(window as any).jetbridge.setReceiverDemand(1,{visible:[{producerId:id,spatialLayer:0,temporalLayer:2}]}),video.producerId);
  await unaffected();const frozen=(await sample(b)).find((s:any)=>s.producerId===video.producerId);await unaffected();const stopped=(await sample(b)).find((s:any)=>s.producerId===video.producerId);
  expect(stopped.framesDecoded).toBe(frozen.framesDecoded);expect(stopped.bytesReceived).toBeGreaterThan(frozen.bytesReceived);
  // Keep the real encoded-loss observation independent of faster spatial
  // synchronization requests; release the owned keyframe after both windows.
  await expect.poll(()=>b.evaluate(id=>(window as any).jetbridge.mediaHealth().find((p:any)=>p.id===id)?.attempts??0,video.consumerId),{timeout:6000}).toBe(1);
  console.log('KEYFRAME_OVERLAP_PROOF',JSON.stringify({requests:keyframes,health:await b.evaluate(()=>(window as any).jetbridge.mediaHealth())}));
  releaseKeyframe();
  await progressUntil(15000,unaffected,async()=> (await sample(b)).find((s:any)=>s.producerId===video.producerId).framesDecoded>stopped.framesDecoded);
  expect(keyframes).toBe(1);console.log('decode stall keyframe recovery ms',Date.now()-start);
  for(let i=0;i<3;i++){const x=(await sample(b)).find((s:any)=>s.producerId===video.producerId);await unaffected();const y=(await sample(b)).find((s:any)=>s.producerId===video.producerId);expect(y.consumerId).toBe(video.consumerId);expect(y.framesDecoded).toBeGreaterThan(x.framesDecoded);}
 }finally{releaseKeyframe();await context.close();}
});
