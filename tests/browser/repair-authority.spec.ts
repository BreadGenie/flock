import {test,expect} from '@playwright/test';
import {progressUntil,observeReceiveEpochs,expectMediaProgress,sampleInbound} from './progress';
import {readFileSync} from 'node:fs';

for(const mode of ['renewal','expiry'])test(`video sender ${mode}: bounded repair and exact unaffected progression`,async({browser})=>{
 test.setTimeout(90000);
 const context=await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
 await observeReceiveEpochs(context);
 const a=await context.newPage(),b=await context.newPage();
 try{
  await a.addInitScript(({mode,firefox})=>{
   const w=window as any;w.senders=[];w.blockVideo=mode==='never';
   const owners=new WeakMap<RTCRtpSender,RTCPeerConnection>();w.senderOwners=owners;let first:RTCPeerConnection|undefined;
   const replace=RTCRtpSender.prototype.replaceTrack;
   RTCRtpSender.prototype.replaceTrack=async function(track){if(w.holdRepair&&track===null){await replace.call(this,null);w.repairHeld=true;await new Promise<void>(r=>w.releaseRepair=r);w.holdRepair=false;return;}if(mode==='never'&&track)w.blockVideo=false;return replace.call(this,w.blockVideo&&track?.kind==='video'&&(mode==='permanent'||owners.get(this)===first)?null:track);};
   const local=RTCPeerConnection.prototype.setLocalDescription;
   RTCPeerConnection.prototype.setLocalDescription=async function(...args){await local.apply(this,args);
    if(this.getSenders().some(s=>s.track?.kind==='video')&&!w.hasFault&&(!first||first.connectionState==='closed'))first=this;if(w.blockVideo&&(mode==='permanent'||this===first))for(const sender of this.getSenders())if(sender.track?.kind==='video')if(firefox){const params=sender.getParameters();params.encodings.forEach(e=>e.active=false);await sender.setParameters(params);}else await replace.call(sender,null);};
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
  if(mode==='expiry'){
    const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;let issued=false;
    await a.route('**/join-token',async route=>{
      if(issued){await route.fulfill({status:503,json:{message:'Fixture authority unavailable'}});return;}issued=true;
      const response=await fetch('http://127.0.0.1:7880/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({...route.request().postDataJSON(),ttl:24})});
      await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
    });
  }
  const room='sender-health-'+Date.now();
  for(const [p,subject] of [[a,'a'],[b,'b']] as const){await p.goto('http://127.0.0.1:7881'+(p===a?'?recovery=1':''));await p.locator('#room').fill(room);await p.locator('#subject').fill(subject);await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');await p.locator('#mic').click();await p.locator('#camera').click();}
  const sample=sampleInbound;
  if(mode!=='never')await expect.poll(async()=> (await sample(b)).filter((s:any)=>s.bytesReceived>0&&(s.kind!=='video'||s.framesDecoded>0)).length).toBe(2);
  await expect.poll(async()=> (await sample(a)).filter((s:any)=>s.bytesReceived>0&&(s.kind!=='video'||s.framesDecoded>0)).length).toBe(2);
  const before=await sample(b),reverse=await sample(a);const inventory=await a.evaluate(async()=> (window as any).jetbridge.mediaInventory());const affected={...before.find((s:any)=>s.kind==='video'),producerId:inventory.producers.find((s:any)=>s.kind==='video').id},healthyAudio=before.find((s:any)=>s.kind==='audio');
  if(mode!=="never")await a.evaluate(async()=>{(window as any).staticVideo=true;});
  await a.evaluate(async({mode,firefox})=>{const w=window as any;const sender=w.senders.find((s:RTCRtpSender)=>s.track?.kind==='video'&&w.senderOwners.get(s)?.connectionState!=='closed');if(!sender){if(mode==='never')return;throw Error('No native video sender');}w.hasFault=true;if(firefox||mode==='encoder'){const params=sender.getParameters();params.encodings.forEach(e=>e.active=false);await sender.setParameters(params);}else await sender.replaceTrack(null);if(mode==='transport'||mode==='permanent')w.blockVideo=true;},{mode,firefox:browser.browserType().name()==='firefox'});
  const unaffected=async()=>{
    const x=await sample(a),y=await sample(b);await b.waitForTimeout(1000);
    for(const [page,old] of [[a,x],[b,y.filter((s:any)=>s.kind!=='video')]] as const){
      const next=await sample(page);const inventory=page===b?await a.evaluate(async()=> (window as any).jetbridge.mediaInventory()):undefined;expect(old).toHaveLength(page===a?2:1);
      for(const r of old){const v=next.find((v:any)=>v.producerId===r.producerId)??((mode==='transport'||mode==='permanent')&&page===b?next.find((v:any)=>v.producerId===inventory?.producers.find((p:any)=>p.kind===r.kind)?.id):undefined);expect(v).toBeTruthy();if(v.producerId!==r.producerId){expect(v.bytesReceived).toBeGreaterThan(0);continue;}expectMediaProgress(r,v);}
    }
  };
  if(mode!=="never")for(let i=0;i<7;i++)await unaffected();
  if(mode!=="never")expect(await a.evaluate(()=>(window as any).jetbridge.mediaHealth().some((p:any)=>p.attempts>0))).toBe(false);
  await a.evaluate(async()=>{(window as any).holdRepair=true;(window as any).staticVideo=false;});
  await progressUntil(15000,unaffected,async()=> !!await a.evaluate(()=>(window as any).repairHeld));
  if(mode==='expiry'){
    const own=await b.evaluate(async()=> (window as any).jetbridge.mediaInventory());
    await expect(a.locator('#status')).toContainText('authority_expired',{timeout:30000});
    await a.evaluate(()=>{(window as any).releaseRepair();});
    await expect.poll(async()=> (await b.evaluate(async()=> (window as any).jetbridge.mediaInventory())).consumers.length,{timeout:12000}).toBe(0);
    for(let i=0;i<3;i++){
      const report=JSON.parse(await b.evaluate(async()=> (window as any).jetbridge.exportDiagnostics()));
      for(const p of own.producers){const row=report.media.find((r:any)=>r.producerId===p.id);expect(row.delta.bytesSent).toBeGreaterThan(0);if(p.kind==='video')expect(row.delta.framesEncoded).toBeGreaterThan(0);}
    }
    expect(await a.evaluate(()=>(window as any).jetbridge.state)).toBe('closed');return;
  }
  const start=Date.now();await a.evaluate(async()=>{await (window as any).jetbridge.renew();});
  await a.evaluate(()=>{(window as any).releaseRepair();});
  const current=await a.evaluate(async()=> (window as any).jetbridge.mediaInventory());
  await expect.poll(async()=>{const rows=await sample(b);return current.producers.every((p:any)=>rows.some((r:any)=>r.producerId===p.id&&r.bytesReceived>0&&(r.kind!=='video'||r.framesDecoded>0)));},{timeout:10000}).toBe(true);
  // Renewal reconstructs both directions. The renewed peer's receive side can
  // become ready after its new publications are already flowing to the other peer.
  const remote=await b.evaluate(async()=> (window as any).jetbridge.mediaInventory());
  await expect.poll(async()=>{const rows=await sample(a);return remote.producers.every((p:any)=>rows.some((r:any)=>r.producerId===p.id&&r.bytesReceived>0&&(r.kind!=='video'||r.framesDecoded>0)));},{timeout:10000}).toBe(true);
  for(let i=0;i<3;i++){
    const x=await sample(a),y=await sample(b);await b.waitForTimeout(1000);
    for(const [p,old] of [[a,x],[b,y]] as const){const next=await sample(p);expect(old).toHaveLength(2);for(const r of old){const v=next.find((v:any)=>v.producerId===r.producerId);expectMediaProgress(r,v);}}
  }
  console.log('renewal during held source repair, restored ms',Date.now()-start);
 }catch(error){console.log('FAULT ERROR',String(error));console.log('RECEIVER_INVENTORY_ON_FAILURE',JSON.stringify(await b.evaluate(async()=>(window as any).jetbridge.mediaInventory())));console.log(await a.evaluate(async()=> (window as any).jetbridge.exportDiagnostics()));throw error;}finally{await context.close();}
});
