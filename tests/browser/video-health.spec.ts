import {test,expect} from '@playwright/test';
import {progressUntil,observeReceiveEpochs,expectMediaProgress,sampleInbound} from './progress';

for(const mode of ['stopped','encoder','never','missing','brief','post-pause','transport','permanent'])test(`video sender ${mode}: bounded repair and exact unaffected progression`,async({browser})=>{
 test.setTimeout(90000);
 const context=await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
 await observeReceiveEpochs(context);
 const a=await context.newPage(),b=await context.newPage();let hideSourceStats=false,hideIngress=false;const layers:any[]=[];
 await a.routeWebSocket('**/signal',socket=>{const server=socket.connectToServer();server.onMessage(raw=>{const m=JSON.parse(String(raw));if(m.event==='consumerLayers')layers.push({at:Date.now(),peer:'a',...m.data});if((hideSourceStats||hideIngress)&&m.result?.observedAt)for(const p of m.result.producers)if(p.connection===m.result.connection&&p.kind==='video')p.stats=[];socket.send(JSON.stringify(m));});});
 await b.routeWebSocket('**/signal',socket=>{const server=socket.connectToServer();server.onMessage(raw=>{const m=JSON.parse(String(raw));if(m.event==='consumerLayers')layers.push({at:Date.now(),peer:'b',...m.data});socket.send(raw);});});
 try{
  await a.addInitScript(({mode,firefox})=>{
   const w=window as any;w.senders=[];w.blockVideo=mode==='never';
   const owners=new WeakMap<RTCRtpSender,RTCPeerConnection>();w.senderOwners=owners;let first:RTCPeerConnection|undefined;
   const stats=RTCRtpSender.prototype.getStats;
   RTCRtpSender.prototype.getStats=async function(){if(w.hideSourceStats&&this.track?.kind==='video')return new Map() as any;const report=await stats.call(this);return w.counterOffset&&this.track?.kind==='video'?new Map([...report].map(([id,r]:[string,any])=>[id,r.type==='outbound-rtp'?{...r,packetsSent:r.packetsSent+1000000}:r])):report;};
   const replace=RTCRtpSender.prototype.replaceTrack;
   RTCRtpSender.prototype.replaceTrack=function(track){if(mode==='never'&&track)w.blockVideo=false;return replace.call(this,w.blockVideo&&track?.kind==='video'&&(mode==='permanent'||owners.get(this)===first)?null:track);};
   const local=RTCPeerConnection.prototype.setLocalDescription;
   RTCPeerConnection.prototype.setLocalDescription=async function(...args){
    await local.apply(this,args);
    if(this.getSenders().some(s=>s.track?.kind==='video')&&!w.hasFault&&(!first||first.connectionState==='closed'))first=this;
    if(w.blockVideo&&(mode==='permanent'||this===first))for(const sender of this.getSenders())if(sender.track?.kind==='video'){
      w.hasFault=true;
      if(firefox){const params=sender.getParameters();params.encodings.forEach(e=>e.active=false);await sender.setParameters(params);}else await replace.call(sender,null);if(!w.impairedAt)w.impairedAt=Date.now();
    }
   };
   const add=RTCPeerConnection.prototype.addTransceiver;
   RTCPeerConnection.prototype.addTransceiver=function(...args){const result=add.apply(this,args);w.senders.push(result.sender);owners.set(result.sender,this);return result;};
   const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getUserMedia=async options=>{
    if(!options?.video)return original(options);
    const canvas=document.createElement('canvas');canvas.width=160;canvas.height=120;const c=canvas.getContext('2d')!;let n=0;w.staticVideo=false;
    setInterval(()=>{if(!w.staticVideo){n=(n+7)%256;c.fillStyle=`rgb(${n},${255-n},0)`;c.fillRect(0,0,160,120);}},80);
    return canvas.captureStream(20);
   };
  },{mode,firefox:browser.browserType().name()==='firefox'});
  const room='sender-health-'+Date.now();
  for(const [p,subject] of [[a,'a'],[b,'b']] as const){await p.goto('http://127.0.0.1:7881');await p.locator('#room').fill(room);await p.locator('#subject').fill(subject);await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');await p.locator('#mic').click();await p.locator('#camera').click();}
  const sample=sampleInbound;
  if(mode!=='never')await expect.poll(async()=> (await sample(b)).filter((s:any)=>s.bytesReceived>0&&(s.kind!=='video'||s.framesDecoded>0)).length).toBe(2);
  await expect.poll(async()=> (await sample(a)).filter((s:any)=>s.bytesReceived>0&&(s.kind!=='video'||s.framesDecoded>0)).length).toBe(2);
  const before=await sample(b),reverse=await sample(a);const inventory=await a.evaluate(async()=> (window as any).jetbridge.mediaInventory());const originalSend=inventory.transports.find((t:any)=>t.direction==='send').id;const affected={...before.find((s:any)=>s.kind==='video'),producerId:inventory.producers.find((s:any)=>s.kind==='video').id},healthyAudio=before.find((s:any)=>s.kind==='audio');
  if(mode!=="never")await a.evaluate(async()=>{(window as any).staticVideo=true;});
  await a.evaluate(async({mode,firefox})=>{const w=window as any;const sender=w.senders.find((s:RTCRtpSender)=>s.track?.kind==='video'&&w.senderOwners.get(s)?.connectionState!=='closed');if(!sender){if(mode==='never')return;throw Error('No native video sender');}w.hasFault=true;w.pauseSender=sender;w.pauseTrack=sender.track;w.counterOffset=mode==='encoder';if(firefox||mode==='encoder'||mode==='missing'){const params=sender.getParameters();params.encodings.forEach(e=>e.active=false);await sender.setParameters(params);}else await sender.replaceTrack(null);if(mode==='transport'||mode==='permanent')w.blockVideo=true;},{mode,firefox:browser.browserType().name()==='firefox'});
  hideIngress=mode==='encoder';
  const unaffected=async()=>{
    const x=await sample(a),y=await sample(b);await b.waitForTimeout(1000);
    for(const [page,old] of [[a,x],[b,y.filter((s:any)=>s.kind!=='video')]] as const){
      const next=await sample(page);const inventory=page===b?await a.evaluate(async()=> (window as any).jetbridge.mediaInventory()):undefined;if(page===b&&(mode==='transport'||mode==='permanent')&&!inventory.transports.some((t:any)=>t.id===originalSend))continue;expect(old).toHaveLength(page===a?2:1);
      for(const r of old){const v=next.find((v:any)=>v.producerId===r.producerId)??((mode==='transport'||mode==='permanent')&&page===b?next.find((v:any)=>v.producerId===inventory?.producers.find((p:any)=>p.kind===r.kind)?.id):undefined);expect(v).toBeTruthy();if(v.producerId!==r.producerId){expect(v.bytesReceived).toBeGreaterThan(0);continue;}expectMediaProgress(r,v);}
    }
  };
  if(mode!=="never")for(let i=0;i<7;i++)await unaffected();
  if(mode!=="never")expect(await a.evaluate(()=>(window as any).jetbridge.mediaHealth().some((p:any)=>p.attempts>0))).toBe(false);
  // Different counter origins need not share an offset. Expose one genuine
  // native counter with a deliberate observation offset, then restore SFU ingress.
  if(mode==='encoder'){const values=await a.evaluate(()=>(window as any).jetbridge.mediaHealth());expect(values.find((p:any)=>p.id===affected.producerId).packets).toBeGreaterThan(1000000);console.log('COUNTER_ORIGIN_OFFSET_OBSERVED');hideIngress=false;await a.evaluate(()=>{(window as any).counterOffset=false;});}
  if(mode==='missing'){hideSourceStats=true;await a.evaluate(()=>{(window as any).hideSourceStats=true;});}
  await a.evaluate(async()=>{(window as any).staticVideo=false;});
  if(mode==='missing'){
    for(let i=0;i<5;i++)await unaffected();
    const health=await a.evaluate(()=>(window as any).jetbridge.mediaHealth());
    expect(health.find((p:any)=>p.id===affected.producerId)).toMatchObject({state:'unknown',attempts:0});
    hideSourceStats=false;await a.evaluate(()=>{(window as any).hideSourceStats=false;});
  }
  const start=mode==='never'?await a.evaluate(()=>(window as any).impairedAt):Date.now();
  if(mode==='brief'){
    const paused=(await sample(b)).find((s:any)=>s.producerId===affected.producerId);
    await unaffected();await unaffected();
    const pauseMs=Date.now()-start;
    await a.evaluate(async()=>{const w=window as any,sender=w.pauseSender as RTCRtpSender;const params=sender.getParameters();params.encodings.forEach(e=>e.active=true);await sender.setParameters(params);await sender.replaceTrack(w.pauseTrack);});
    const report=JSON.parse(await a.evaluate(async()=>(window as any).jetbridge.exportDiagnostics()));
    console.log('SHORT_PAUSE_PROOF',JSON.stringify({pauseMs,recovery:report.recovery}));
    expect(report.recovery).toEqual([]);
    await progressUntil(5000,unaffected,async()=>(await sample(b)).some((s:any)=>s.producerId===affected.producerId&&s.consumerId===affected.consumerId&&s.framesDecoded>paused.framesDecoded));
    return;
  }
  if(mode!=="never")await unaffected();const stopped=(await sample(b)).find((s:any)=>s.producerId===affected.producerId);if(mode!=="never")await unaffected();if(mode!=="never")expect((await sample(b)).find((s:any)=>s.producerId===affected.producerId).bytesReceived).toBe(stopped.bytesReceived);
  if(mode==='permanent'){
    await progressUntil(45000,unaffected,async()=> (await a.locator('#status').textContent())?.includes('media_recovery_exhausted')??false);
    const report=JSON.parse(await a.evaluate(async()=> (window as any).jetbridge.exportDiagnostics()));
    expect(report.recovery.map((e:any)=>e.action)).toEqual(['replace_track','restart_send_ice','republish','replace_send_transport','exhausted']);
    console.log('sender permanent give-up/observed ms',report.recovery.find((e:any)=>e.action==='exhausted').at-start,Date.now()-start);
    const count=report.recovery.length;
    const inventory=await a.evaluate(async()=> (window as any).jetbridge.mediaInventory());const audioId=inventory.producers.find((p:any)=>p.kind==='audio').id;
    await progressUntil(15000,unaffected,async()=> (await sample(b)).some((s:any)=>s.producerId===audioId&&s.bytesReceived>0));
    for(let i=0;i<4;i++){const before=(await sample(b)).find((s:any)=>s.producerId===audioId);await unaffected();expectMediaProgress(before,(await sample(b)).find((s:any)=>s.producerId===audioId));}
    expect(JSON.parse(await a.evaluate(async()=> (window as any).jetbridge.exportDiagnostics())).recovery).toHaveLength(count);return;
  }
  // A republish can leak one frame before the old-transport fault is reapplied.
  // Full transport recovery requires a new native send transport as well as decode.
  await progressUntil(35000,unaffected,async()=>{const rows=await sample(b);const current=await a.evaluate(async()=> (window as any).jetbridge.mediaInventory());const expected=current.producers.find((p:any)=>p.kind==='video')?.id;if(mode==='transport'&&current.transports.some((t:any)=>t.id===originalSend))return false;return rows.some((s:any)=>s.producerId===expected&&(mode!=='transport'||s.producerId!==affected.producerId)&&s.framesDecoded>(mode==='transport'||mode==='never'?0:stopped.framesDecoded)&&s.bytesReceived>(mode==='transport'||mode==='never'?0:stopped.bytesReceived)&&(typeof stopped?.totalAudioEnergy!=='number'||s.totalAudioEnergy>stopped.totalAudioEnergy));});
  const repairMs=Date.now()-start;const report=JSON.parse(await a.evaluate(async()=> (window as any).jetbridge.exportDiagnostics()));if(mode==='transport')console.log('SENDER_PHASE_PROOF',JSON.stringify({mode,start,repairMs,recovery:report.recovery,phases:report.recoveryPhases,layers}));if(mode==='transport')expect(repairMs).toBeLessThan(9000);const attempt=report.recovery.find((e:any)=>e.id===affected.producerId&&e.action==='replace_track');expect(attempt).toBeTruthy();if(mode==='transport')expect(report.recovery.some((e:any)=>e.action==='replace_send_transport')).toBe(true);console.log('sender',mode,'detection/repair ms',attempt.at-start,repairMs);
  for(let i=0;i<3;i++){const x=await sample(b);await unaffected();const y=await sample(b);if(mode==='transport'){const current=await a.evaluate(async()=> (window as any).jetbridge.mediaInventory());for(const p of current.producers){const old=x.find((r:any)=>r.producerId===p.id),next=y.find((r:any)=>r.producerId===p.id);expect(next.bytesReceived).toBeGreaterThan(old.bytesReceived);if(p.kind==='video')expect(next.framesDecoded).toBeGreaterThan(old.framesDecoded);}continue;}expect(y.find((s:any)=>s.producerId===healthyAudio.producerId).bytesReceived).toBeGreaterThan(x.find((s:any)=>s.producerId===healthyAudio.producerId).bytesReceived);expect(y.find((s:any)=>s.kind==='video').bytesReceived).toBeGreaterThan(x.find((s:any)=>s.kind==='video').bytesReceived);}
  if(mode==='post-pause'){
    const count=JSON.parse(await a.evaluate(async()=>(window as any).jetbridge.exportDiagnostics())).recovery.length;
    const before=(await sample(b)).find((s:any)=>s.kind==='video');
    const restore=a.evaluate(async()=>{
      const w=window as any;
      const sender=w.senders.find((s:RTCRtpSender)=>s.track?.kind==='video'&&w.senderOwners.get(s)?.getTransceivers().some((t:RTCRtpTransceiver)=>t.sender===s&&['sendonly','sendrecv'].includes(t.currentDirection??''))) as RTCRtpSender;
      if(!sender)throw Error('No active video sender after repair');
      const params=sender.getParameters();params.encodings.forEach(e=>e.active=false);await sender.setParameters(params);
      const at=Date.now();await new Promise(r=>setTimeout(r,2000));
      if(w.senderOwners.get(sender)?.connectionState!=='closed'){const fresh=sender.getParameters();fresh.encodings.forEach(e=>e.active=true);await sender.setParameters(fresh);}
      return Date.now()-at;
    });
    void restore.catch(()=>{});
    await unaffected();await unaffected();const pauseMs=await restore;
    const report=JSON.parse(await a.evaluate(async()=>(window as any).jetbridge.exportDiagnostics()));
    console.log('POST_REPAIR_PAUSE_PROOF',JSON.stringify({pauseMs,before:count,after:report.recovery.length,recovery:report.recovery}));
    expect(report.recovery).toHaveLength(count);
    await progressUntil(5000,unaffected,async()=>(await sample(b)).some((s:any)=>s.producerId===before.producerId&&s.consumerId===before.consumerId&&s.framesDecoded>before.framesDecoded));
  }
  const after=await sample(a);expect(reverse.every((s:any)=>after.some((v:any)=>v.producerId===s.producerId&&v.bytesReceived>s.bytesReceived))).toBe(true);
 }catch(error){console.log('FAULT ERROR',String(error));console.log('SENDER_LAYER_PROOF',JSON.stringify({mode,layers}));console.log(await a.evaluate(async()=> (window as any).jetbridge.exportDiagnostics()));throw error;}finally{await context.close();}
});
