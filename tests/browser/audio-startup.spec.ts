import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {start} from '../../packages/server/dist/index.js';

test('microphones that fit the selection slots receive media before a level report',async({browser})=>{
 process.env.TURN_SECRET_FILE=process.cwd()+"/.dev/data/turn-secret";
 process.env.TURN_URLS="turn:127.0.0.1:3478?transport=udp";
 const app=await start({port:7871,rtcPort:50131,testParticipantLimit:4});
 const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 const context=await browser.newContext();
 const room='startup-'+Date.now();
 try{
  async function join(subject:string,gain:number){
   const p=await context.newPage();
   await p.route('**/config',r=>r.fulfill({json:{signaling:'ws://127.0.0.1:7871/signal'}}));
   await p.route('**/join-token',async r=>{const response=await fetch('http://127.0.0.1:7871/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:r.request().postData()});await r.fulfill({status:response.status,contentType:'application/json',body:await response.text()});});
   await p.goto('http://127.0.0.1:7881');
   await p.evaluate(gain=>{const ctx=new AudioContext(),osc=ctx.createOscillator(),volume=ctx.createGain(),dest=ctx.createMediaStreamDestination();volume.gain.value=gain;osc.connect(volume).connect(dest);osc.start();(window as any).startupAudio=ctx;navigator.mediaDevices.getUserMedia=async()=>{await ctx.resume();return dest.stream;};},gain);
   await p.locator('#room').fill(room);await p.locator('#subject').fill(subject);await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');
   return p;
  }
  const first=await join('first',.1);await first.locator('#mic').click();
  const receiver=await join('receiver',0);
  await expect.poll(async()=>(await receiver.evaluate(async()=>(window as any).jetbridge.inboundStats())).filter((s:any)=>s.bytesReceived>0).length).toBe(1);
  // A below-threshold source produces real RTP but no qualifying level report.
  // Once room observation has begun this must still be ready without waiting
  // for speech: both microphones fit in the three selection slots.
  const quiet=await join('quiet',.00001);await quiet.locator('#mic').click();
  await expect.poll(()=>quiet.evaluate(async()=>(await (window as any).jetbridge.mediaInventory()).producers.length)).toBe(1);
  const id=await quiet.evaluate(async()=>(await (window as any).jetbridge.mediaInventory()).producers[0].id);
  await expect.poll(async()=>(await receiver.evaluate(async()=>(window as any).jetbridge.inboundStats())).some((s:any)=>s.producerId===id&&s.bytesReceived>0),{timeout:5000}).toBe(true);
 }finally{await context.close();await app.close();}
});

test('three other open microphones fit when the receiver also publishes its own microphone',async({browser})=>{
 process.env.TURN_SECRET_FILE=process.cwd()+"/.dev/data/turn-secret";
 process.env.TURN_URLS="turn:127.0.0.1:3478?transport=udp";
 const app=await start({port:7872,rtcPort:50133,testParticipantLimit:4});
 const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 const context=await browser.newContext();
 const room='own-mic-'+Date.now();
 try{
  async function join(subject:string,gain:number){
   const p=await context.newPage();
   await p.route('**/config',r=>r.fulfill({json:{signaling:'ws://127.0.0.1:7872/signal'}}));
   await p.route('**/join-token',async r=>{const response=await fetch('http://127.0.0.1:7872/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:r.request().postData()});await r.fulfill({status:response.status,contentType:'application/json',body:await response.text()});});
   await p.goto('http://127.0.0.1:7881');
   await p.evaluate(gain=>{const ctx=new AudioContext(),osc=ctx.createOscillator(),volume=ctx.createGain(),dest=ctx.createMediaStreamDestination();volume.gain.value=gain;osc.connect(volume).connect(dest);osc.start();(window as any).startupAudio=ctx;navigator.mediaDevices.getUserMedia=async()=>{await ctx.resume();return dest.stream;};},gain);
   await p.locator('#room').fill(room);await p.locator('#subject').fill(subject);await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');
   return p;
  }
  const receiver=await join('receiver',.1);await receiver.locator('#mic').click();
  const others=[];
  for(let i=0;i<3;i++){const page=await join('quiet-'+i,.00001);await page.locator('#mic').click();others.push(page);}
  await expect.poll(()=>others[2].evaluate(async()=>(await (window as any).jetbridge.mediaInventory()).producers.length)).toBe(1);
  const id=await others[2].evaluate(async()=>(await (window as any).jetbridge.mediaInventory()).producers[0].id);
  await expect.poll(async()=>(await receiver.evaluate(async()=>(window as any).jetbridge.inboundStats())).some((s:any)=>s.producerId===id&&s.bytesReceived>0),{timeout:5000}).toBe(true);
  await expect.poll(async()=>(await receiver.evaluate(async()=>(window as any).jetbridge.inboundStats())).filter((s:any)=>s.bytesReceived>0).length).toBe(3);
  console.log('OWN_MIC_SLOT_PROOF',JSON.stringify(await receiver.evaluate(async()=>(window as any).jetbridge.inboundStats())));
 }finally{await context.close();await app.close();}
});
