import {test,expect} from '@playwright/test';
import {sampleInbound,observeReceiveEpochs,expectMediaProgress} from './progress';

test('periodic health sampling leaves new subscriptions responsive',async({browser})=>{
 test.setTimeout(45000);
 const context=await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
 await observeReceiveEpochs(context);
 const a=await context.newPage(),b=await context.newPage();
 let armed=false,closing=false,healthAt=0,queue=Promise.resolve();
 const barriers=new Map<number,()=>void>(),cancelDelays=new Set<()=>void>(),timeline:any[]=[];
 const diagnosticDelay=()=>new Promise<void>(resolve=>{
  const finish=()=>{clearTimeout(timer);cancelDelays.delete(finish);resolve();};
  const timer=setTimeout(finish,3000);cancelDelays.add(finish);
 });
 try{
  await b.routeWebSocket('**/signal',socket=>{
   const server=socket.connectToServer();
   socket.onMessage(raw=>{
    const m=JSON.parse(String(raw));
    queue=queue.then(async()=>{
     if(closing)return;
     if(armed&&m.method==='mediaEvidence'){
      const done=new Promise<void>(resolve=>barriers.set(m.id,resolve));
      healthAt||=Date.now();timeline.push({at:Date.now(),method:m.method,event:'request'});
      server.send(raw);await done;
     }else{timeline.push({at:Date.now(),method:m.method,event:'request'});server.send(raw);}
    });
   });
   server.onMessage(async raw=>{
    const m=JSON.parse(String(raw)),release=barriers.get(m.id);
    if(!release){if(!closing)socket.send(raw);return;}
    const diagnostics=!!m.result?.udp||Array.isArray(m.result?.workers);
    timeline.push({at:Date.now(),event:'evidence-ready',diagnostics});
    try{
     // Preserve the gateway's FIFO semantics while injecting diagnostic work
     // latency. Real evidence/counters are unchanged; RTP keeps flowing.
     if(diagnostics)await diagnosticDelay();
     if(!closing)socket.send(raw);
    }finally{barriers.delete(m.id);release();}
   });
  });
  const room='health-signaling-'+Date.now();
  for(const [p,subject] of [[a,'a'],[b,'b']] as const){
   await p.goto('http://127.0.0.1:7881');await p.locator('#room').fill(room);await p.locator('#subject').fill(subject);
   await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');
  }
  await a.locator('#mic').click();
  await expect.poll(async()=>(await sampleInbound(b)).some((r:any)=>r.kind==='audio'&&r.bytesReceived>0)).toBe(true);
  const audio=(await sampleInbound(b)).find((r:any)=>r.kind==='audio');
  armed=true;await expect.poll(()=>healthAt).toBeGreaterThan(0);
  const start=Date.now();await a.locator('#camera').click();
  await expect.poll(async()=>(await a.evaluate(async()=>(window as any).jetbridge.mediaInventory())).producers.some((r:any)=>r.kind==='video')).toBe(true);
  const id=(await a.evaluate(async()=>(window as any).jetbridge.mediaInventory())).producers.find((r:any)=>r.kind==='video').id;
  await expect.poll(async()=>(await sampleInbound(b)).some((r:any)=>r.producerId===id&&r.framesDecoded>0),{timeout:1000,intervals:[25]}).toBe(true);
  const elapsedMs=Date.now()-start;
  expect(elapsedMs).toBeLessThan(1000);
  expectMediaProgress(audio,(await sampleInbound(b)).find((r:any)=>r.producerId===audio.producerId));
  console.log('HEALTH_SIGNALING_PROOF',JSON.stringify({healthAt,start,elapsedMs,timeline}));
 }catch(error){console.log('HEALTH_SIGNALING_FAILURE',JSON.stringify({healthAt,timeline}));throw error;}
 finally{
  closing=true;for(const cancel of cancelDelays)cancel();for(const release of barriers.values())release();
  await queue;await context.close();
 }
});
