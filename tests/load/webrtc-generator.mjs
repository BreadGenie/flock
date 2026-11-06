import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
const n=Number(process.env.N??100),browser=await chromium.launch({headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage']});
let aborted=false;
const pressure=()=>Object.fromEntries(['cpu','memory'].map(k=>[k,Number(readFileSync('/proc/pressure/'+k,'utf8').split('avg10=')[1].split(' ')[0])]));
const baseline=pressure();
const cgroup=()=>{try{return {memoryBytes:Number(readFileSync('/sys/fs/cgroup/memory.current','utf8')),cpu:readFileSync('/sys/fs/cgroup/cpu.stat','utf8')}}catch{return {}}};
const monitor=setInterval(async()=>{const p=pressure();console.log('GENERATOR_RESOURCE',JSON.stringify({n,pressure:p,cgroup:cgroup(),memory:readFileSync('/proc/meminfo','utf8').split('\n').filter(l=>/MemAvailable|MemFree|SwapFree/.test(l))}));if(p.memory>baseline.memory+.1||p.cpu>50||(cgroup().memoryBytes??0)>5*1024**3){aborted=true;await browser.close();}},1000);
try{
 const room='webrtc-'+crypto.randomUUID(),pages=[],times=[];
 const newPage=async(publisher)=>{
  const context=await browser.newContext();const page=await context.newPage();pages.push(page);
  page.on('console',m=>console.log('BROWSER',m.text()));page.on('pageerror',e=>console.log('BROWSER_ERROR',String(e)));
  await page.goto('http://127.0.0.1:17898');await page.waitForFunction(()=>typeof window.startProbe==='function');
  await page.evaluate(options=>window.startProbe(options),{room,publisher});return page;
 };
 for(let offset=0;offset<n;offset+=20){
  const group=Math.floor(offset/100);const page=pages[group]??await newPage(offset===0);
  const all=await page.evaluate(({offset,count})=>window.controller.join(offset,count),{offset,count:Math.min(20,n-offset)});
  times.push(...all.slice(-Math.min(20,n-offset)));const sorted=[...times].sort((a,b)=>a-b);
  console.log('JOIN_PROGRESS',JSON.stringify({n,joined:times.length,p50:sorted[Math.floor(sorted.length*.5)],p95:sorted[Math.floor(sorted.length*.95)],max:sorted.at(-1)}));
 }
 await new Promise(r=>setTimeout(r,3000));
 const sample=async()=> (await Promise.all(pages.map(p=>p.evaluate(()=>window.controller.sample())))).flat();
 const senderBefore=await pages[0].evaluate(()=>window.controller.senderStats()),before=await sample();
 await new Promise(r=>setTimeout(r,10000));
 const after=await sample(),senderAfter=await pages[0].evaluate(()=>window.controller.senderStats());
 const intervals=after.flatMap(e=>e.paths.map(p=>{const b=before.find(x=>x.receiver===e.receiver).paths.find(q=>q.producer===p.producer);return {receiver:e.receiver,producer:p.producer,kind:p.kind,ssrc:p.ssrc,startTimestamp:b.timestamp,endTimestamp:p.timestamp,received:p.packetsReceived-b.packetsReceived,lost:p.packetsLost-b.packetsLost,energy:p.totalAudioEnergy-b.totalAudioEnergy,frames:p.framesDecoded-b.framesDecoded,intervalFps:(p.framesDecoded-b.framesDecoded)/((p.timestamp-b.timestamp)/1000),width:p.frameWidth,height:p.frameHeight};}));
 const invalid=intervals.filter(p=>!(p.received>0)||p.lost>0||(p.receiver<3&&(p.kind==='audio'?!(p.energy>0):!(p.intervalFps>=27&&p.width===1280&&p.height===720))));
 times.sort((a,b)=>a-b);
 const result={n,burst:20,contexts:pages.length,publishers:1,publishedSources:2,holdMs:10000,joinIncludesGrantAndMediaMs:{p50:times[Math.floor(n*.5)],p95:times[Math.floor(n*.95)],max:times.at(-1)},senderBefore,senderAfter,intervals,invalid,pass:invalid.length===0};
 console.log('WEBRTC_RESULT',JSON.stringify(result));if(!result.pass)process.exitCode=2;
 await Promise.all(pages.map(p=>p.evaluate(()=>window.controller.close())));
}catch(e){console.log('WEBRTC_FAILURE',JSON.stringify({n,aborted,error:String(e)}));process.exitCode=1;}
finally{clearInterval(monitor);await browser.close();}
