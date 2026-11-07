import {test,expect} from '@playwright/test';
test('louder fourth microphone replaces a selected speaker within one second without deselection repairs',async({browser})=>{
 const {start}=await import('../../packages/server/dist/index.js');const {readFileSync}=await import('node:fs');
 process.env.TURN_SECRET_FILE=process.cwd()+"/.dev/data/turn-secret";process.env.TURN_URLS="turn:127.0.0.1:3478?transport=udp";
 const app=await start({port:7868,rtcPort:50127,testParticipantLimit:6,testFaults:true});
 const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 const context=await browser.newContext();const pages=[];const consumeAttempts:string[]=[];let pauseAudio:(id:string)=>void=()=>{throw Error('No receiver socket');};
 try{
  const room='selection-'+Date.now();
  for(let i=0;i<5;i++){
   const p=await context.newPage();pages.push(p);
   if(i===4)await p.routeWebSocket('**/signal',socket=>{const server=socket.connectToServer();pauseAudio=id=>server.send(JSON.stringify({id:999999,method:'testPauseConsumer',data:{consumerId:id}}));socket.onMessage(raw=>{const m=JSON.parse(String(raw));if(m.method==='consume')consumeAttempts.push(m.data.producerId);server.send(raw);});});
   await p.addInitScript(()=>{const w=window as any;w.testSenders=[];const add=RTCPeerConnection.prototype.addTransceiver;RTCPeerConnection.prototype.addTransceiver=function(...args){const t=add.apply(this,args);w.testSenders.push(t.sender);return t;};});
   await p.route('**/config',r=>r.fulfill({json:{signaling:'ws://127.0.0.1:7868/signal'}}));
   await p.route('**/join-token',async r=>{const response=await fetch('http://127.0.0.1:7868/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:r.request().postData()});await r.fulfill({status:response.status,contentType:'application/json',body:await response.text()});});
   await p.goto('http://127.0.0.1:7881');
   await p.evaluate((i)=>{const ctx=new AudioContext(),osc=ctx.createOscillator(),gain=ctx.createGain(),dest=ctx.createMediaStreamDestination();gain.gain.value=[.04,.08,.16,.01][i]??0;osc.connect(gain).connect(dest);osc.start();(window as any).speakerGain=gain;(window as any).speakerContext=ctx;navigator.mediaDevices.getUserMedia=async()=>{await ctx.resume();return dest.stream;};},i);
   await p.locator('#room').fill(room);await p.locator('#subject').fill('speaker-'+i);await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');if(i<4){await p.evaluate(()=>{const b=document.createElement('button');b.id='start-speaker';b.textContent='Start speaker';b.onclick=()=>{void (window as any).speakerContext.resume();};document.body.append(b);});await p.locator('#start-speaker').click();await expect.poll(()=>p.evaluate(()=>(window as any).speakerContext.state)).toBe('running');await p.locator('#mic').click();}
  }
  const receiver=pages[4];const sample=()=>receiver.evaluate(async()=>(window as any).jetbridge.inboundStats());
  const ids=await Promise.all(pages.slice(0,4).map(p=>p.evaluate(async()=>(await (window as any).jetbridge.mediaInventory()).producers[0].id)));
  await expect.poll(async()=>(await sample()).filter((s:any)=>s.bytesReceived>0).length).toBe(3);
  await expect.poll(async()=>(await sample()).some((s:any)=>s.producerId===ids[3])).toBe(false);
  console.log('SPEAKER_IDS',ids);await receiver.waitForTimeout(1000);
  await receiver.waitForTimeout(300);expect(consumeAttempts.includes(ids[3])).toBe(false);
  const began=Date.now();await pages[3].evaluate(()=>{(window as any).speakerGain.gain.value=.8;});
  await expect.poll(async()=>(await sample()).some((s:any)=>s.producerId===ids[3]&&s.bytesReceived>0),{timeout:1000,intervals:[25]}).toBe(true);
  const switchMs=Date.now()-began;console.log('SPEAKER_SWITCH_MS',switchMs);expect(switchMs).toBeLessThan(1000);
  const quietBegan=Date.now();
  await pages[3].evaluate(async()=>{(window as any).speakerGain.gain.value=0;const s=(window as any).testSenders.find((s:RTCRtpSender)=>s.track?.kind==='audio');(window as any).detachedAudio={sender:s,track:s.track};await s.replaceTrack(null);});
  await expect.poll(async()=>(await sample()).some((s:any)=>s.producerId===ids[0]&&s.bytesReceived>0),{timeout:1000,intervals:[25]}).toBe(true);
  const quietSwitchMs=Date.now()-quietBegan;console.log('QUIETER_SPEAKER_SWITCH_MS',quietSwitchMs);expect(quietSwitchMs).toBeLessThan(1000);
  // Focused distribution runs keep the same setup, switches and latency budget.
  if(process.env.SPEAKER_TIMING_ONLY==='1')return;
  await receiver.waitForTimeout(5000);
  const report=JSON.parse(await receiver.evaluate(async()=>(window as any).jetbridge.exportDiagnostics()));
  expect(report.recovery.filter((e:any)=>e.action==='recreate_consumer')).toHaveLength(0);
  expect((await receiver.evaluate(async()=>(window as any).jetbridge.mediaInventory())).consumers).toHaveLength(3);
  const chosen=(await sample()).find((s:any)=>s.producerId===ids[0]);
  await Promise.all(pages.slice(0,4).map(p=>p.evaluate(()=>{(window as any).speakerGain.gain.value=0;})));
  await expect.poll(async()=>(await receiver.evaluate(async()=>(window as any).jetbridge.mediaInventory())).consumers.filter((c:any)=>c.paused).length,{timeout:3000}).toBe(3);
  const warmIds=(await receiver.evaluate(async()=>(window as any).jetbridge.mediaInventory())).consumers.map((c:any)=>c.id).sort();
  await receiver.evaluate(async()=>(window as any).jetbridge.setReceiverDemand(1,{visible:[]}));
  expect((await receiver.evaluate(async()=>(window as any).jetbridge.mediaInventory())).consumers.map((c:any)=>c.id).sort()).toEqual(warmIds);
  await pages[3].evaluate(async()=>{const w=window as any;w.speakerGain.gain.value=.8;await w.detachedAudio.sender.replaceTrack(w.detachedAudio.track);});
  await expect.poll(async()=>(await sample()).some((s:any)=>s.producerId===ids[3]&&s.bytesReceived>0),{timeout:1000,intervals:[25]}).toBe(true);
  const pool=await receiver.evaluate(async()=>(window as any).jetbridge.mediaInventory());
  expect(pool.consumers).toHaveLength(3);expect(pool.consumers.filter((c:any)=>c.paused)).toHaveLength(2);
  console.log('WARM_POOL_AFTER_NEW_SPEAKER',JSON.stringify(pool.consumers));
  expect((await sample()).find((s:any)=>s.producerId===ids[0]).consumerId).toBe(chosen.consumerId);
  const frozenChosen=(await sample()).find((s:any)=>s.producerId===ids[0]);
  await pages[0].evaluate(()=>{(window as any).speakerGain.gain.value=.8;});
  await expect.poll(async()=>{const c=(await sample()).find((s:any)=>s.producerId===ids[0]);return c?.consumerId===chosen.consumerId&&c.bytesReceived>frozenChosen.bytesReceived;},{timeout:1000,intervals:[25]}).toBe(true);
  console.log('WARM_POOL_REUSED',chosen.consumerId);
  const beforeOther=(await pages[1].evaluate(async()=>(window as any).jetbridge.inboundStats())).find((s:any)=>s.producerId===ids[0]);
  const affected=(await sample()).find((s:any)=>s.producerId===ids[0]);
  await receiver.evaluate(()=>{const w=window as any;let revision=1;w.demandChurnErrors=[];w.demandChurn=setInterval(()=>{void w.jetbridge.setReceiverDemand(++revision,{visible:[]}).catch((e:any)=>w.demandChurnErrors.push(e.code));},250);});
  const repairBegan=Date.now();pauseAudio(affected.consumerId);
  await expect.poll(async()=>(await sample()).some((s:any)=>s.producerId===ids[0]&&s.consumerId!==affected.consumerId&&s.bytesReceived>0),{timeout:10000}).toBe(true);
  await receiver.evaluate(()=>clearInterval((window as any).demandChurn));
  expect(await receiver.evaluate(()=>(window as any).demandChurnErrors)).toEqual([]);
  const afterOther=(await pages[1].evaluate(async()=>(window as any).jetbridge.inboundStats())).find((s:any)=>s.producerId===ids[0]);
  expect(afterOther.consumerId).toBe(beforeOther.consumerId);expect(afterOther.bytesReceived).toBeGreaterThan(beforeOther.bytesReceived);
  console.log('AUDIO_REPAIR_DURING_VIDEO_DEMAND_MS',Date.now()-repairBegan);


 }catch(error){console.log('SPEAKER_FAILURE',JSON.stringify(await Promise.all(pages.map(p=>p.evaluate(async()=>({context:(window as any).speakerContext?.state,gain:(window as any).speakerGain?.gain.value,report:JSON.parse(await (window as any).jetbridge.exportDiagnostics())}))))));throw error;}finally{await context.close();await app.close();}
});
