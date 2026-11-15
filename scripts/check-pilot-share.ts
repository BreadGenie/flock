// Real-form login and decoded-media qualification. Never log credentials.
import {readFileSync} from 'node:fs';
import {chromium,firefox,expect} from '@playwright/test';
import {writeTone} from '../docs/suite-adapter-assets/decoded-media.js';
const root=process.cwd()+'/.dev/suite-pilot',state=JSON.parse(readFileSync(root+'/state.json','utf8'));
const origin=process.env.PILOT_CHECK_ORIGIN??'http://127.0.0.1:18085';
const count=Number(process.env.PILOT_CHECK_COUNT??2),type=process.env.PILOT_CHECK_BROWSER==='firefox'?firefox:chromium;
const accounts=Object.entries(JSON.parse(readFileSync(root+'/private/team-accounts.json','utf8'))).slice(0,count);
const tone=root+'/private/share-tone.wav';writeTone(tone);
const browser=await type.launch({headless:true,...type===firefox?{firefoxUserPrefs:{'media.navigator.streams.fake':true,'media.navigator.permission.disabled':true,'media.autoplay.default':0,'media.autoplay.block-webaudio':false}}:{args:['--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+tone]}});
const pages=[];
try{
 for(const [user,password] of accounts){
  const context=await browser.newContext(type===chromium?{permissions:['camera','microphone']}:{});
  await context.addInitScript(()=>{(window as any).__name=(fn:any)=>fn});
  const page=await context.newPage();pages.push(page);const signals:string[]=[];
  page.on('websocket',socket=>{if(new URL(socket.url()).pathname==='/signal'){signals.push(socket.url());console.log('PILOT_SIGNAL',socket.url())}});
  page.on('response',r=>{if(r.status()>=400)console.log('HTTP_FAILURE',r.status(),new URL(r.url()).pathname)});
  await page.goto(origin+'/login?redirect-to='+encodeURIComponent('/meet/internal-sdk/'+state.room));
  console.log('LOGIN_PAGE',page.url());await page.locator('#login_email').fill(user);await page.locator('#login_password').fill(String(password));
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  console.log('LOGIN_SUBMITTED');await expect(page.getByRole('button',{name:'Join',exact:true})).toBeVisible({timeout:20000});
  console.log('JOIN_READY');await page.getByRole('button',{name:'Join',exact:true}).click();
  await page.getByRole('button',{name:'Enable microphone',exact:true}).click();
  await page.getByRole('button',{name:'Enable camera',exact:true}).click();
  expect(signals).toEqual([origin.replace(/^http/,'ws')+'/signal']);
 }
 for(const [receiver,page] of pages.entries()){
  await page.bringToFront();await page.getByRole('heading',{name:'Group call',exact:true}).click();
  await expect.poll(()=>page.locator('video').evaluateAll((els:HTMLVideoElement[])=>els.filter(e=>!e.muted&&e.videoWidth>0&&!e.paused).length),{timeout:15000}).toBe(count-1);
  const rows=await page.evaluate(async()=>{
   const videos=[...document.querySelectorAll('video')].filter(e=>!e.muted),audios=[...document.querySelectorAll('audio')].filter(e=>!e.muted&&e.srcObject instanceof MediaStream);
   console.log('REMOTE_MEDIA',videos.length,audios.map(e=>({paused:e.paused,tracks:(e.srcObject as MediaStream).getTracks().length})));
   const canvas=document.createElement('canvas');canvas.width=160;canvas.height=120;const x=canvas.getContext('2d',{willReadFrequently:true})!;
   const hashes=videos.map(()=>new Set<number>()),frames=videos.map(()=>0),tokens=videos.map(()=>0);
   videos.forEach((v,i)=>{const tick=()=>{frames[i]++;tokens[i]=v.requestVideoFrameCallback(tick)};tokens[i]=v.requestVideoFrameCallback(tick)});
   for(let n=0;n<8;n++){await new Promise(r=>setTimeout(r,250));for(const [i,v] of videos.entries()){x.drawImage(v,0,0,160,120);let h=2166136261;for(const value of x.getImageData(0,0,160,120).data)h=Math.imul(h^value,16777619);hashes[i].add(h)}}
   const ac=new AudioContext(),analysers=audios.map(audio=>{if(audio.paused)throw Error('Audio playback absent');const source=ac.createMediaStreamSource(audio.srcObject as MediaStream),analyser=ac.createAnalyser();source.connect(analyser);return analyser});
   await Promise.race([ac.resume(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Audio resume deadline')),5000))]);
   const audible=audios.map(()=>0),samples=new Float32Array(2048);
   for(let n=0;n<10;n++){await new Promise(r=>setTimeout(r,100));for(const [i,analyser] of analysers.entries()){analyser.getFloatTimeDomainData(samples);if(Math.sqrt(samples.reduce((s,v)=>s+v*v,0)/samples.length)>.005)audible[i]++}}
   videos.forEach((v,i)=>v.cancelVideoFrameCallback(tokens[i]));
   return videos.map((v,i)=>({frames:frames[i],unique:hashes[i].size,audible:audible[i]}));
  });
  expect(rows).toHaveLength(count-1);
  for(const [remote,result] of rows.entries()){console.log('PILOT_SHARE_SAMPLE',JSON.stringify({browser:type.name(),count,receiver,remote,...result}));expect(result.frames).toBeGreaterThan(10);expect(result.unique).toBeGreaterThan(3);expect(result.audible).toBeGreaterThanOrEqual(8);console.log('PILOT_SHARE_DECODED',JSON.stringify({browser:type.name(),count,receiver,remote,...result}))}
 }
 console.log('PILOT_SHARE_BROWSER_PASS',type.name(),count);
}finally{
 for(const page of pages)await page.getByRole('button',{name:'Leave',exact:true}).click({timeout:2000}).catch(()=>{});
 await browser.close();
}
