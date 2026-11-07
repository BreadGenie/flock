import {test,expect} from '@playwright/test';
import {observeReceiveEpochs,sampleInbound,expectMediaProgress} from './progress';

test('progress samples wait for a complete native receive SDP epoch',async({browser})=>{
 const context=await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
 await observeReceiveEpochs(context);
 const a=await context.newPage(),b=await context.newPage();
 try{
  await b.addInitScript(()=>{
   const w=window as any,local=RTCPeerConnection.prototype.setLocalDescription;
   RTCPeerConnection.prototype.setLocalDescription=async function(...args){
    if(w.holdAnswer && this.remoteDescription?.type==='offer'){
     w.answerHeld=true;
     await new Promise<void>(resolve=>{w.releaseAnswer=resolve;});
     w.holdAnswer=false;
    }
    return local.apply(this,args);
   };
  });
  const room='receive-stats-'+Date.now();
  for(const [page,subject] of [[a,'a'],[b,'b']] as const){
   await page.goto('http://127.0.0.1:7881');await page.locator('#room').fill(room);await page.locator('#subject').fill(subject);
   await page.locator('#join').click();await expect(page.locator('#status')).toHaveText('joined');
   await page.locator('#mic').click();await page.locator('#camera').click();
  }
  await expect.poll(async()=> (await sampleInbound(b)).filter((r:any)=>r.bytesReceived>0).length).toBe(2);
  const before=(await sampleInbound(b)).find((r:any)=>r.kind==='audio');
  expect(before.observation.subject).toBe('b');
  expect(before.observation.peer).toBeTruthy();
  expect(before.observation.wall).toBeGreaterThan(0);
  expect(before.observation.monotonic).toBeGreaterThan(0);
  expect(before.observation.native.timestamp).toBeGreaterThan(0);
  expect(before.observation.native.bytesReceived).toBe(before.bytesReceived);
  const expectedVideo=(await sampleInbound(b)).find((r:any)=>r.kind==='video');
  // A settled SDP alone does not guarantee a complete native stats report.
  // Omit one real report once, as happens during Firefox speaker negotiation.
  await b.evaluate(()=>{const w=window as any,read=w.jetbridge.inboundStats.bind(w.jetbridge);let first=true;w.jetbridge.inboundStats=async()=>{const rows=await read();if(first){first=false;return rows.filter((r:any)=>r.kind!=='video');}return rows;};});
  const video=(await sampleInbound(b,[expectedVideo.producerId])).find((r:any)=>r.kind==='video');
  expect(video).toBeTruthy();
  expect(video.consumerId).toBe(expectedVideo.consumerId);
  await b.evaluate(()=>{(window as any).holdAnswer=true;});
  await a.evaluate(()=>(window as any).jetbridge.unpublish('camera'));
  await expect.poll(()=>b.evaluate(()=>(window as any).answerHeld),{intervals:[20]}).toBe(true);
  let settled=false;
  const reading=sampleInbound(b).finally(()=>{settled=true;});
  // Give an ordinary native getStats read time to finish while the real answer
  // remains held. A sample from the half-applied SDP must not escape.
  await b.waitForTimeout(100);
  const settledDuringAnswer=settled;
  await b.evaluate(()=>{(window as any).releaseAnswer();});
  const after=(await reading).find((r:any)=>r.producerId===before.producerId);
  expect(settledDuringAnswer).toBe(false);
  expect(after.receiveEpoch).toBeGreaterThan(before.receiveEpoch);
  console.log('RECEIVE_COUNTER_EPOCH',JSON.stringify({before,after}));
  expectMediaProgress(before,after);
  await b.waitForTimeout(1000);
  expectMediaProgress(after,(await sampleInbound(b)).find((r:any)=>r.producerId===before.producerId));
 }finally{await context.close();}
});
