import {test,expect} from '@playwright/test';
test('disable during capture cancels old intent; concurrent enables share one publication',async({browser})=>{
 const context=await browser.newContext({permissions:['camera','microphone']});
 const a=await context.newPage(),b=await context.newPage();
 try {
  const room='publication-'+Date.now();
  for(const [page,subject] of [[a,'a'],[b,'b']] as const){
   await page.goto('http://127.0.0.1:7881');await page.locator('#room').fill(room);await page.locator('#subject').fill(subject);await page.locator('#join').click();await expect(page.locator('#status')).toHaveText('joined');
  }
  const cancelled=await a.evaluate(async()=>{
   const media=navigator.mediaDevices,original=media.getUserMedia.bind(media);
   let release!:()=>void,started!:()=>void;
   const barrier=new Promise<void>(r=>release=r),capturing=new Promise<void>(r=>started=r);
   media.getUserMedia=async options=>{const stream=await original(options);started();await barrier;return stream;};
   const call=(window as any).jetbridge;
   const pending=call.publishMic().then(()=>false,()=>true);
   await capturing;await call.unpublish('mic');release();
   const cancelled=await pending;media.getUserMedia=original;
   return cancelled;
  });
  expect(cancelled).toBe(true);
  await a.evaluate(async()=>{const call=(window as any).jetbridge;await Promise.all([call.publishMic(),call.publishMic()]);await call.publishCamera();});
  const sample=()=>b.evaluate(async()=> (await (window as any).jetbridge.inboundStats()));
  await expect.poll(async()=> (await sample()).filter((s:any)=>s.bytesReceived>0).length).toBe(2);
  const before=await sample();await expect.poll(async()=>{const after=await sample();return before.every((s:any)=>after.some((v:any)=>v.kind===s.kind&&v.bytesReceived>s.bytesReceived));}).toBe(true);
 }finally{await context.close();}
});
