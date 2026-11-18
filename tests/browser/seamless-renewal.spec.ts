import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const gateway = process.env.SEAMLESS_GATEWAY ?? 'http://127.0.0.1:7880';
const demo = process.env.SEAMLESS_DEMO ?? 'http://127.0.0.1:7881';
const traceEnabled = process.env.SEAMLESS_TRACE === '1';

// Native receiver counters, sampled within each page so driver latency cannot
// hide an interruption. Track replacement never resets a monitored baseline.
for(const reduced of [false,true])test(reduced?'permission reduction stops denied video immediately and preserves allowed media':'scheduled renewal preserves camera mic and screen across three renewals', async ({browser}) => {
  test.setTimeout(100000);
  const browsers: import('@playwright/test').Browser[]=[];
  const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
  const room='seamless-'+Date.now();let monitoring=false,reductionAcknowledged:number|undefined;
  const phases: {peer:number;phase:string;at:number;id?:number;transport?:string}[]=[];
  const phase=(peer:number,name:string,details?:{id?:number;transport?:string})=>
    phases.push({peer,phase:name,at:Date.now(),...details});
  const pages=[];const acknowledgements:number[][]=[[],[],[]];const removals:{id:string;at:number}[][]=[[],[],[]];const renewals=[0,0,0];const closed:string[][]=[[],[],[]];
  const trace=traceEnabled?await import('./renewal-trace'):undefined;
  try {
    for(let i=0;i<3;i++) {
      const peerBrowser=await browser.browserType().launch(test.info().project.use.launchOptions);browsers.push(peerBrowser);
      const context=await peerBrowser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
      if(process.env.SEAMLESS_CONSUMER_DIR)await context.route(demo+'/**',async route=>{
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
      if(trace)await page.addInitScript(trace.installRenewalTrace);
      await page.route('**/join-token',async route=>{
        const data=route.request().postDataJSON();
        phase(i,'grant:request');
        const response=await fetch(gateway+'/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({...data,ttl:24,...(reduced&&i===0&&monitoring&&renewals[0]>=1?{actions:['publish_audio','subscribe']}: {})})});
        const body=await response.text();
        phase(i,'grant:response');
        await route.fulfill({status:response.status,contentType:'application/json',body});
      });
      await page.routeWebSocket('**/signal',socket=>{
        const server=socket.connectToServer();
        const pending=new Map<number,{method:string;transport?:string}>();
        socket.onMessage(raw=>{
          const m=JSON.parse(String(raw));
          if(m.method==='renew'||m.method==='restartIce'||(traceEnabled&&['requestKeyFrame','resume','consume','setConsumerPaused'].includes(m.method))) {
            const transport=m.data?.transportId;
            pending.set(m.id,{method:m.method,transport});
            phase(i,m.method+':request',{id:m.id,transport});
          }
          server.send(raw);
        });
        server.onMessage(raw=>{
          const m=JSON.parse(String(raw)),request=pending.get(m.id);
          if(request){
            pending.delete(m.id);
            phase(i,request.method+(m.error?':error':':response'),{id:m.id,transport:request.transport});
            if(request.method==='renew'&&m.result){
              renewals[i]++;acknowledgements[i].push(Date.now());
              if(reduced&&i===0&&!m.result.actions.includes('publish_video'))reductionAcknowledged??=Date.now();
            }
          }
          if(traceEnabled&&m.event==='consumerLayers')phase(i,'consumerLayers');
          if(m.event==='producerClosed'){closed[i].push(m.data.id);removals[i].push({id:m.data.id,at:Date.now()});}
          socket.send(raw);
        });
      });
      await page.goto(demo+'?recovery=1'+(process.env.SEAMLESS_ICE==='relay'?'&ice=relay&turn=udp':''));
      await page.locator('#room').fill(room);await page.locator('#subject').fill('p'+i);await page.locator('#join').click();
      await expect(page.locator('#status')).toHaveText('joined');
      await page.evaluate(async()=>{const c=(window as any).jetbridge;await c.publishMic();await c.publishCamera();if((document.querySelector('#subject') as HTMLInputElement).value==='p0')await c.publishScreen();});
    }
    for(const p of pages)await expect.poll(()=>p.evaluate(async()=>(await (window as any).jetbridge.inboundStats()).filter((s:any)=>s.kind==='video'?s.framesDecoded>0:s.totalAudioEnergy>0).length)).toBe(p===pages[0]?4:5);
    const before=await Promise.all(pages.map(p=>p.evaluate(()=>(window as any).jetbridge.mediaInventory())));
    const started=[...renewals];monitoring=true;
    const denied=reduced?before[0].producers.filter((p:any)=>p.kind==='video').map((p:any)=>p.id):[];
    if(trace) for(const p of pages)await p.evaluate(trace.startRenewalTrace);
    for(const p of pages)await p.evaluate(({denied,traceEnabled})=>{
      const w=window as any;w.gaps={};w.renewalClosed=[];
      const c=w.jetbridge,old=c.onTrackClosed;c.onTrackClosed=(id:string)=>{w.renewalClosed.push(id);if(denied.includes(id))for(const s of Object.values(w.gaps) as any[])if(s.producerId===id)s.stopped=true;old?.(id);};
      const recordGap=(s:any,now:number)=>{
        const gap=now-s.last;
        if(gap<=s.worst)return;
        s.worst=gap;
        s.worstSince=performance.timeOrigin+s.last;
        s.worstAt=performance.timeOrigin+now;
      };
      w.monitor=setInterval(async()=>{
        const now=performance.now();
        const mark=traceEnabled?w.renewalTrace.mark:undefined;
        for(const pc of w.peers)for(const receiver of pc.getReceivers()){
          const element=[...document.querySelectorAll<HTMLMediaElement>('#remote video,#remote audio')].find(el=>(el.srcObject as MediaStream)?.getTracks().includes(receiver.track));
          const publication=element&&c.getPublications().find((p:any)=>p.id===element.id);
          if(!publication)continue;
          const queryAt=mark?performance.timeOrigin+performance.now():undefined;
          for(const r of (await receiver.getStats()).values())if(r.type==='inbound-rtp'){
            mark?.({
              event:'sample', producerId:element!.id, key:publication.connection+':'+publication.source,
              sampleAt:performance.timeOrigin+now, queryAt, statsAt:r.timestamp,
              packets:r.packetsReceived, lastPacketAt:r.lastPacketReceivedTimestamp,
              frames:r.framesDecoded, samples:r.totalSamplesReceived, keyFrames:r.keyFramesDecoded,
              dropped:r.framesDropped, lost:r.packetsLost, plis:r.pliCount, nacks:r.nackCount,
              jitterTarget:r.jitterBufferTargetDelay,
            });
            const kind=receiver.track.kind,count=kind==='video'?r.framesDecoded:r.totalSamplesReceived;
            w.counterFields??=Object.keys(r);
            if(typeof count!=='number'||count===0)continue;
            const key=publication.connection+':'+publication.source;
            const s=w.gaps[key]??={kind,producerId:element.id,count,last:now,worst:0};
            if(count!==s.count){recordGap(s,now);s.last=now;s.count=count;}
          }
        }
        for(const s of Object.values(w.gaps) as any[])if(!s.stopped)recordGap(s,now);
      },40);
    },{denied,traceEnabled});
    try { await expect.poll(()=>Math.min(...renewals.map((n,i)=>n-started[i])),{timeout:65000}).toBeGreaterThanOrEqual(3); } finally {
      console.log('SEAMLESS_RENEWAL_OBSERVATION',JSON.stringify({renewals,started,phases,observations:await Promise.all(pages.map(p=>p.evaluate(()=>{const w=window as any;return {gaps:w.gaps,counterFields:w.counterFields,closed:w.renewalClosed,status:document.querySelector('#status')?.textContent};})))}));
    }
    const after=await Promise.all(pages.map(p=>p.evaluate(()=>(window as any).jetbridge.mediaInventory())));
    const proof=await Promise.all(pages.map(p=>p.evaluate(()=>{const w=window as any;clearInterval(w.monitor);return {gaps:w.gaps,counterFields:w.counterFields,closed:w.renewalClosed};})));
    console.log('SEAMLESS_RENEWAL_PROOF',JSON.stringify({renewals,started,phases,before,after,proof,closed,acknowledgements,removals,reductionAcknowledged}));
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
  } finally {
    try {
      if(trace) {
        const traces=await Promise.all(pages.map(p=>p.evaluate(trace.finishRenewalTrace)));
        console.log('SEAMLESS_RENEWAL_TRACE',JSON.stringify(traces));
      }
    } finally {
      await Promise.all(browsers.map(b=>b.close()));
    }
  }
});
