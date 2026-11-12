import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
for(const count of (process.env.GROUP_SIZES??'3,6,10,25').split(',').map(Number))test(`ordinary group ${count} has per-receiver moving video and decoded audio`,async({browser})=>{
 test.setTimeout(240000);
 const context=await browser.newContext();const pages=[];const joins:number[]=[];
 const room='group-'+randomUUID();
 const serverPid=readFileSync('.dev/server.pid','utf8').trim();
 const cpu=()=>[serverPid,...readFileSync(`/proc/${serverPid}/task/${serverPid}/children`,'utf8').trim().split(/\s+/)].filter(Boolean).map(pid=>{
  const fields=readFileSync(`/proc/${pid}/stat`,'utf8').split(') ')[1].split(' ');return {pid,ticks:Number(fields[11])+Number(fields[12])};
 });
 const cpuStart=cpu(),cpuAt=Date.now();
 try {
  for(let i=0;i<count;i++){
   const p=await context.newPage();pages.push(p);
   await p.addInitScript((index) => {
    const Native=WebSocket;(window as any).groupSignal=[];
    (window as any).WebSocket=class extends Native {constructor(url:string,protocols?:string|string[]){super(url,protocols);this.addEventListener('message',event=>{const m=JSON.parse(event.data);if(m.event==='receiverPolicy'||m.event==='receiverEvicted'||m.error)(window as any).groupSignal.push(m);});}};
    const native=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=async constraints=>{
     if(constraints.video)return native({video:{width:160,height:120,frameRate:10}});
     const context=new AudioContext(), oscillator=context.createOscillator(), gain=context.createGain(), destination=context.createMediaStreamDestination();
     oscillator.frequency.value=300+index*30;gain.gain.value=[0.8,0.2,0.05,0.0125][index]??0.001;
     oscillator.connect(gain).connect(destination);oscillator.start();await context.resume();
     (window as any).groupAudio={context,gain};return destination.stream;
    };
   },i);
   await p.goto('http://127.0.0.1:7892');
   await p.locator('#room').fill(room);await p.locator('#subject').fill('group-'+i);
   const began=Date.now();await p.locator('#join').click();await expect(p.getByLabel('Connection state')).toHaveText('joined',{timeout:3000});joins.push(Date.now()-began);
   await p.getByRole('button',{name:'Microphone',exact:true}).click({timeout:5000});
   await p.getByRole('button',{name:'Camera',exact:true}).click({timeout:5000});
   console.log('GROUP_JOIN',JSON.stringify({count,participant:i,ms:joins.at(-1)}));
  }
  const rows=[];
  for(const [receiver,p] of pages.entries()){
   const videoCount=Math.min(16,count-1),audioCount=Math.min(3,count-1);
   const stats=()=>p.evaluate(()=>(window as any).jetbridge.inboundStats());
   await expect.poll(async()=>{const s=await stats();return s.filter((r:any)=>r.kind==='video'&&r.framesDecoded>0).length;},{timeout:15000}).toBe(videoCount);
   const before=await stats();await p.waitForTimeout(1000);const after=await stats();
   const video=after.filter((r:any)=>r.kind==='video'&&before.some((b:any)=>b.producerId===r.producerId&&r.framesDecoded>b.framesDecoded));
   const audio=after.filter((r:any)=>r.kind==='audio'&&before.some((b:any)=>b.producerId===r.producerId&&r.totalAudioEnergy>b.totalAudioEnergy));
   console.log('GROUP_RECEIVER',JSON.stringify({count,receiver,before,after}));
   expect(video.length,`receiver ${receiver} video`).toBe(videoCount);
   expect(audio.length,`receiver ${receiver} audio`).toBe(audioCount);
   const bitrate=after.reduce((sum:number,r:any)=>sum+Math.max(0,r.bytesReceived-(before.find((b:any)=>b.producerId===r.producerId)?.bytesReceived??r.bytesReceived))*8,0);
   rows.push({receiver,video:video.length,audio:audio.length,bitrate,stats:after});
  }
  console.log('GROUP_RESULT',JSON.stringify({cpu:cpu().map(row=>({pid:row.pid,percent:100*(row.ticks-(cpuStart.find(r=>r.pid===row.pid)?.ticks??row.ticks))/(Date.now()-cpuAt)*10})),browser:browser.browserType().name(),count,joins,receivers:rows}));
 }catch(error){for(const [receiver,p] of pages.entries())console.error('GROUP_FAILURE',JSON.stringify({count,receiver,snapshot:await p.evaluate(()=>({snapshot:(window as any).jetbridge?.getSnapshot(),signal:(window as any).groupSignal})).catch(()=>null)}));throw error;}finally{for(const p of pages)await p.getByRole('button',{name:'Leave',exact:true}).click({timeout:1000}).catch(()=>{});await context.close();}
});
