import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

// Native receiver counters, sampled within each page so driver latency cannot
// hide an interruption. Track replacement never resets a monitored baseline.
test('scheduled renewal preserves camera mic and screen across three renewals', async ({browser}) => {
  test.setTimeout(100000);
  const context = await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
  const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
  const room='seamless-'+Date.now();
  const pages=[];const renewals=[0,0,0];const closed:string[][]=[[],[],[]];
  try {
    for(let i=0;i<3;i++) {
      const page=await context.newPage();pages.push(page);
      await page.addInitScript(()=>{
        const w=window as any;w.peers=[];
        const Native=RTCPeerConnection;
        w.RTCPeerConnection=new Proxy(Native,{construct(target,args){const pc=new target(...args as [RTCConfiguration]);w.peers.push(pc);return pc;}});
        navigator.mediaDevices.getDisplayMedia=async()=>{
          const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
          const x=canvas.getContext('2d')!;let n=0;
          setInterval(()=>{x.fillStyle=n++%2?'#06f':'#f06';x.fillRect(0,0,640,360);},33);
          return canvas.captureStream(30);
        };
      });
      await page.route('**/join-token',async route=>{
        const data=route.request().postDataJSON();
        const response=await fetch('http://127.0.0.1:7880/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({...data,ttl:24})});
        await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
      });
      await page.routeWebSocket('**/signal',socket=>{
        const server=socket.connectToServer(),pending=new Set<number>();
        socket.onMessage(raw=>{const m=JSON.parse(String(raw));if(m.method==='renew')pending.add(m.id);server.send(raw);});
        server.onMessage(raw=>{const m=JSON.parse(String(raw));if(pending.delete(m.id)&&m.result)renewals[i]++;if(m.event==='producerClosed')closed[i].push(m.data.id);socket.send(raw);});
      });
      await page.goto('http://127.0.0.1:7881?recovery=1');
      await page.locator('#room').fill(room);await page.locator('#subject').fill('p'+i);await page.locator('#join').click();
      await expect(page.locator('#status')).toHaveText('joined');
      await page.evaluate(async()=>{const c=(window as any).jetbridge;await c.publishMic();await c.publishCamera();if((document.querySelector('#subject') as HTMLInputElement).value==='p0')await c.publishScreen();});
    }
    for(const p of pages)await expect.poll(()=>p.evaluate(async()=>(await (window as any).jetbridge.inboundStats()).filter((s:any)=>s.kind==='video'?s.framesDecoded>0:s.totalAudioEnergy>0).length)).toBe(p===pages[0]?4:5);
    const before=await Promise.all(pages.map(p=>p.evaluate(()=>(window as any).jetbridge.mediaInventory())));
    for(const p of pages)await p.evaluate(()=>{
      const w=window as any;w.gaps={};w.renewalClosed=[];
      const c=w.jetbridge,old=c.onTrackClosed;c.onTrackClosed=(id:string)=>{w.renewalClosed.push(id);old?.(id);};
      w.monitor=setInterval(async()=>{
        const now=performance.now();
        const native=new Map<string,any>();
        for(const pc of w.peers)for(const r of (await pc.getStats()).values())native.set(r.id,r);
        for(const row of await c.inboundStats()){
          const r=native.get(row.statsId),publication=c.getPublications().find((p:any)=>p.id===row.producerId);
          if(!r||!publication)continue;
          const count=row.kind==='video'?row.framesDecoded:r.totalSamplesReceived;
          if(typeof count!=='number'||count===0)continue;
          const key=publication.connection+':'+publication.source;
          const s=w.gaps[key]??={kind:row.kind,count,last:now,worst:0};
          if(count!==s.count){s.worst=Math.max(s.worst,now-s.last);s.last=now;s.count=count;}
        }
        for(const s of Object.values(w.gaps) as any[])s.worst=Math.max(s.worst,now-s.last);
      },40);
    });
    try { await expect.poll(()=>Math.min(...renewals),{timeout:65000}).toBeGreaterThanOrEqual(3); } finally {
      console.log('SEAMLESS_RENEWAL_OBSERVATION',JSON.stringify({renewals,observations:await Promise.all(pages.map(p=>p.evaluate(()=>{const w=window as any;return {gaps:w.gaps,closed:w.renewalClosed,status:document.querySelector('#status')?.textContent};})))}));
    }
    const after=await Promise.all(pages.map(p=>p.evaluate(()=>(window as any).jetbridge.mediaInventory())));
    const proof=await Promise.all(pages.map(p=>p.evaluate(()=>{const w=window as any;clearInterval(w.monitor);return {gaps:w.gaps,closed:w.renewalClosed};})));
    console.log('SEAMLESS_RENEWAL_PROOF',JSON.stringify({renewals,before,after,proof,closed}));
    for(let i=0;i<pages.length;i++){
      expect(proof[i].closed).toEqual([]);expect(closed[i]).toEqual([]);
      for(const key of ['producers','consumers','transports'])expect(after[i][key].map((v:any)=>v.id).sort()).toEqual(before[i][key].map((v:any)=>v.id).sort());
      expect(Object.keys(proof[i].gaps)).toHaveLength(i===0?4:5);
      for(const gap of Object.values(proof[i].gaps) as any[])expect(gap.worst,JSON.stringify(gap)).toBeLessThanOrEqual(300);
    }
  } finally {await context.close();}
});
