import {test,expect} from '@playwright/test';
test('one paused SFU audio Consumer is recreated while video and reverse media keep flowing',async({browser})=>{
 const {start}=await import('../../packages/server/dist/index.js');
 const {readFileSync}=await import('node:fs');
 process.env.TURN_SECRET_FILE=process.cwd()+"/.dev/data/turn-secret";
 process.env.TURN_URLS="turn:127.0.0.1:3478?transport=udp";
 const app=await start({port:7896,rtcPort:50103,testFaults:true});
 const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 const context=await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
 const a=await context.newPage(),b=await context.newPage();let pause:(id:string)=>void=()=>{throw Error('No socket');};
 try{
  await b.routeWebSocket('**/signal',socket=>{const server=socket.connectToServer();pause=id=>server.send(JSON.stringify({id:999999,method:'testPauseConsumer',data:{consumerId:id}}));});
  const room='receiver-health-'+Date.now();
  for(const [p,subject] of [[a,'a'],[b,'b']] as const){
   await p.route('**/config',r=>r.fulfill({json:{signaling:'ws://127.0.0.1:7896/signal'}}));
   await p.route('**/join-token',async r=>{const response=await fetch('http://127.0.0.1:7896/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:r.request().postData()});await r.fulfill({status:response.status,contentType:'application/json',body:await response.text()});});
   await p.goto('http://127.0.0.1:7881');await p.locator('#room').fill(room);await p.locator('#subject').fill(subject);await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');await p.locator('#mic').click();await p.locator('#camera').click();
  }
  const sample=(p:typeof a)=>p.evaluate(async()=> (window as any).jetbridge.inboundStats());
  await expect.poll(async()=> (await sample(b)).filter((s:any)=>s.bytesReceived>0&&(s.kind!=='video'||s.framesDecoded>0)).length).toBe(2);
  const rows=await sample(b),audio=rows.find((s:any)=>s.kind==='audio'),video=rows.find((s:any)=>s.kind==='video');
  pause(audio.consumerId);const start=Date.now();
  await b.waitForTimeout(1000);const frozen=(await sample(b)).find((s:any)=>s.producerId===audio.producerId);await b.waitForTimeout(1000);expect((await sample(b)).find((s:any)=>s.producerId===audio.producerId).bytesReceived).toBe(frozen.bytesReceived);
  await expect.poll(async()=> (await sample(b)).some((s:any)=>s.producerId===audio.producerId&&s.consumerId!==audio.consumerId&&s.bytesReceived>0),{timeout:15000}).toBe(true);
  const repairMs=Date.now()-start;const report=JSON.parse(await b.evaluate(async()=> (window as any).jetbridge.exportDiagnostics()));const attempt=report.recovery.find((e:any)=>e.id===audio.consumerId&&e.action==='recreate_consumer');expect(attempt).toBeTruthy();console.log('receive detection/repair ms',attempt.at-start,repairMs);
  for(let i=0;i<3;i++){const before=await sample(b),reverse=await sample(a);await b.waitForTimeout(1000);const after=await sample(b),reverseAfter=await sample(a);expect(before.every((s:any)=>after.some((v:any)=>v.producerId===s.producerId&&v.bytesReceived>s.bytesReceived&&(s.kind!=='video'||v.framesDecoded>s.framesDecoded)&&(typeof s.totalAudioEnergy!=='number'||v.totalAudioEnergy>s.totalAudioEnergy)))).toBe(true);expect(reverse.every((s:any)=>reverseAfter.some((v:any)=>v.producerId===s.producerId&&v.bytesReceived>s.bytesReceived))).toBe(true);expect(after.find((s:any)=>s.kind==='video').consumerId).toBe(video.consumerId);}
  expect((await b.evaluate(async()=> (window as any).jetbridge.mediaInventory())).consumers).toHaveLength(2);
 }finally{await context.close();await app.close();}
});
