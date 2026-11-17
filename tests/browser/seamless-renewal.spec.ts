import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

// Native receiver counters, sampled within each page so driver latency cannot
// hide an interruption. Track replacement never resets a monitored baseline.
for(const reduced of [false,true])test(reduced?'permission reduction stops denied video immediately and preserves allowed media':'scheduled renewal preserves camera mic and screen across three renewals', async ({browser}) => {
  test.setTimeout(100000);
  const browsers: import('@playwright/test').Browser[]=[];
  const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
  const room='seamless-'+Date.now();let monitoring=false,reductionAcknowledged:number|undefined;
  const pages=[];const acknowledgements:number[][]=[[],[],[]];const removals:{id:string;at:number}[][]=[[],[],[]];const renewals=[0,0,0];const closed:string[][]=[[],[],[]];
  try {
    for(let i=0;i<3;i++) {
      const peerBrowser=await browser.browserType().launch(test.info().project.use.launchOptions);browsers.push(peerBrowser);
      const context=await peerBrowser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
      if(process.env.SEAMLESS_CONSUMER_DIR)await context.route('http://127.0.0.1:7881/**',async route=>{
        const path=new URL(route.request().url()).pathname;
        if(path!=='/'&&!/^\/assets\/[a-zA-Z0-9_.-]+$/.test(path))return route.fallback();
        await route.fulfill({path:process.env.SEAMLESS_CONSUMER_DIR+'/'+(path==='/'?'index.html':path.slice(1))});
      });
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
        const response=await fetch('http://127.0.0.1:7880/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({...data,ttl:24,...(reduced&&i===0&&monitoring&&renewals[0]>=1?{actions:['publish_audio','subscribe']}: {})})});
        await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
      });
      await page.routeWebSocket('**/signal',socket=>{
        const server=socket.connectToServer(),pending=new Set<number>();
        socket.onMessage(raw=>{const m=JSON.parse(String(raw));if(m.method==='renew')pending.add(m.id);server.send(raw);});
        server.onMessage(raw=>{const m=JSON.parse(String(raw));if(pending.delete(m.id)&&m.result){renewals[i]++;acknowledgements[i].push(Date.now());if(reduced&&i===0&&!m.result.actions.includes('publish_video'))reductionAcknowledged??=Date.now();}if(m.event==='producerClosed'){closed[i].push(m.data.id);removals[i].push({id:m.data.id,at:Date.now()});}socket.send(raw);});
      });
      await page.goto('http://127.0.0.1:7881?recovery=1'+(process.env.SEAMLESS_ICE==='relay'?'&ice=relay&turn=udp':''));
      await page.locator('#room').fill(room);await page.locator('#subject').fill('p'+i);await page.locator('#join').click();
      await expect(page.locator('#status')).toHaveText('joined');
      await page.evaluate(async()=>{const c=(window as any).jetbridge;await c.publishMic();await c.publishCamera();if((document.querySelector('#subject') as HTMLInputElement).value==='p0')await c.publishScreen();});
    }
    for(const p of pages)await expect.poll(()=>p.evaluate(async()=>(await (window as any).jetbridge.inboundStats()).filter((s:any)=>s.kind==='video'?s.framesDecoded>0:s.totalAudioEnergy>0).length)).toBe(p===pages[0]?4:5);
    const before=await Promise.all(pages.map(p=>p.evaluate(()=>(window as any).jetbridge.mediaInventory())));
    const started=[...renewals];monitoring=true;
    const denied=reduced?before[0].producers.filter((p:any)=>p.kind==='video').map((p:any)=>p.id):[];
    for(const p of pages)await p.evaluate((denied)=>{
      const w=window as any;w.gaps={};w.renewalClosed=[];
      const c=w.jetbridge,old=c.onTrackClosed;c.onTrackClosed=(id:string)=>{w.renewalClosed.push(id);if(denied.includes(id))for(const s of Object.values(w.gaps) as any[])if(s.producerId===id)s.stopped=true;old?.(id);};
      w.monitor=setInterval(async()=>{
        const now=performance.now();
        for(const pc of w.peers)for(const receiver of pc.getReceivers()){
          const element=[...document.querySelectorAll<HTMLMediaElement>('#remote video,#remote audio')].find(el=>(el.srcObject as MediaStream)?.getTracks().includes(receiver.track));
          const publication=element&&c.getPublications().find((p:any)=>p.id===element.id);
          if(!publication)continue;
          for(const r of (await receiver.getStats()).values())if(r.type==='inbound-rtp'){
            const kind=receiver.track.kind,count=kind==='video'?r.framesDecoded:r.totalSamplesReceived;
            w.counterFields??=Object.keys(r);
            if(typeof count!=='number'||count===0)continue;
            const key=publication.connection+':'+publication.source;
            const s=w.gaps[key]??={kind,producerId:element.id,count,last:now,worst:0};
            if(count!==s.count){s.worst=Math.max(s.worst,now-s.last);s.last=now;s.count=count;}
          }
        }
        for(const s of Object.values(w.gaps) as any[])if(!s.stopped)s.worst=Math.max(s.worst,now-s.last);
      },40);
    },denied);
    try { await expect.poll(()=>Math.min(...renewals.map((n,i)=>n-started[i])),{timeout:65000}).toBeGreaterThanOrEqual(3); } finally {
      console.log('SEAMLESS_RENEWAL_OBSERVATION',JSON.stringify({renewals,started,observations:await Promise.all(pages.map(p=>p.evaluate(()=>{const w=window as any;return {gaps:w.gaps,counterFields:w.counterFields,closed:w.renewalClosed,status:document.querySelector('#status')?.textContent};})))}));
    }
    const after=await Promise.all(pages.map(p=>p.evaluate(()=>(window as any).jetbridge.mediaInventory())));
    const proof=await Promise.all(pages.map(p=>p.evaluate(()=>{const w=window as any;clearInterval(w.monitor);return {gaps:w.gaps,counterFields:w.counterFields,closed:w.renewalClosed};})));
    console.log('SEAMLESS_RENEWAL_PROOF',JSON.stringify({renewals,started,before,after,proof,closed,acknowledgements,removals,reductionAcknowledged}));
    for(let i=0;i<pages.length;i++){
      const expectedClosed=i===0?[]:denied;
      expect(proof[i].closed.sort()).toEqual([...expectedClosed].sort());expect(closed[i].sort()).toEqual([...expectedClosed].sort());
      for(const key of ['producers','consumers','transports'])expect(after[i][key].map((v:any)=>v.id).sort()).toEqual(before[i][key].filter((v:any)=>!denied.includes(key==='consumers'?v.producerId:v.id)).map((v:any)=>v.id).sort());
      expect(Object.keys(proof[i].gaps)).toHaveLength(i===0?4:5);
      for(const gap of Object.values(proof[i].gaps) as any[])expect(gap.worst,JSON.stringify(gap)).toBeLessThanOrEqual(300);
    }
    if(reduced){
      expect(after[0].producers.map((p:any)=>p.kind)).toEqual(['audio']);
      // Remote closure notifications precede the reducing renewal ACK on the
      // origin; all are emitted only after the SFU has stopped those Producers.
      expect(reductionAcknowledged).toBeDefined();
      for(const rows of removals.slice(1))for(const row of rows)expect(row.at-reductionAcknowledged!).toBeLessThanOrEqual(300);
    }
  } finally {await Promise.all(browsers.map(b=>b.close()));}
});
