// Actual isolated Suite pilot. Credentials stay inside the local browser context.
import {readFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import {writeTone} from '../docs/suite-adapter-assets/decoded-media.js';
const base='.dev/suite-pilot',accounts=JSON.parse(readFileSync(base+'/private/accounts.json','utf8'));
const tone=base+'/private/lobby-tone.wav';writeTone(tone);
const browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+process.cwd()+'/'+tone]});
const pages=[];
try{
 for(const [user,password] of Object.entries(accounts.accounts).slice(0,2)){
  const context=await browser.newContext({permissions:['microphone','camera']});
  const response=await context.request.post('http://127.0.0.1:18082/api/method/login',{form:{usr:user,pwd:String(password)}});expect(response.ok()).toBe(true);
  const page=await context.newPage();pages.push(page);page.on('pageerror',error=>console.log('PILOT_PAGE_ERROR',error.message));page.on('websocket',ws=>ws.on('framereceived',event=>{try{const m=JSON.parse(String(event.payload));if(m.error)console.log('PILOT_WS_ERROR',m.error.code)}catch{}}));page.on('response',async response=>{if(response.url().includes('internal_sdk.') && true)console.log('PILOT_API_STATUS',response.url().split('.').at(-1),response.status(),(await response.json().catch(()=>({}))).exc_type)});await page.goto(accounts.url);
  await page.getByRole('button',{name:'Join',exact:true}).click();
  await expect(page.getByRole('button',{name:'Enable microphone',exact:true})).toBeEnabled({timeout:15000});
  await page.getByRole('button',{name:'Enable microphone',exact:true}).click();await page.getByRole('button',{name:'Enable camera',exact:true}).click();
 }
 const guest=await (await browser.newContext({permissions:['microphone','camera']})).newPage();pages.push(guest);
 await guest.goto(accounts.url);await guest.getByLabel('Guest display name').fill('Lobby visitor');await guest.getByRole('button',{name:'Join',exact:true}).click();
 await expect(guest.getByRole('status').filter({hasText:'Waiting for host approval'})).toBeVisible({timeout:15000});
 const waiting=pages[0].getByRole('region',{name:'Waiting room'});await expect(waiting).toContainText('Lobby visitor',{timeout:15000});
 await waiting.getByRole('button',{name:'Admit',exact:true}).click();
 await expect(guest.getByRole('button',{name:'Enable microphone',exact:true})).toBeEnabled({timeout:15000});
 await guest.getByRole('button',{name:'Enable microphone',exact:true}).click();await guest.getByRole('button',{name:'Enable camera',exact:true}).click();
 for(let index=0;index<pages.length;index++){
  const page=pages[index];
  await expect.poll(()=>page.locator('video').evaluateAll((els:HTMLVideoElement[])=>els.filter(e=>!e.muted&&e.videoWidth>0&&!e.paused).length)).toBe(2);
  await expect.poll(()=>page.locator('audio').evaluateAll((els:HTMLAudioElement[])=>els.filter(e=>!e.muted&&!e.paused).length)).toBe(2);
  const proof=await page.evaluate(async()=>{
   const videos=[...document.querySelectorAll('video')].filter(e=>!e.muted),audio=[...document.querySelectorAll('audio')].filter(e=>!e.muted);
   const before=videos.map(v=>v.getVideoPlaybackQuality().totalVideoFrames),context=new AudioContext();await context.resume();
   const analysers=audio.map(a=>{const source=context.createMediaStreamSource(a.srcObject as MediaStream),analyser=context.createAnalyser();source.connect(analyser);return {source,analyser,peak:0}});
   try{for(let i=0;i<10;i++){await new Promise(r=>setTimeout(r,100));for(const row of analysers){const data=new Float32Array(row.analyser.fftSize);row.analyser.getFloatTimeDomainData(data);row.peak=Math.max(row.peak,Math.sqrt(data.reduce((sum,v)=>sum+v*v,0)/data.length));}}
    return {videoFrames:videos.map((v,i)=>v.getVideoPlaybackQuality().totalVideoFrames-before[i]),audioRms:analysers.map(a=>a.peak)};
   }finally{for(const row of analysers)row.source.disconnect();await context.close()}
  });
  for(const frames of proof.videoFrames)expect(frames).toBeGreaterThan(5);for(const rms of proof.audioRms)expect(rms).toBeGreaterThan(.005);
  console.log('PILOT_LOBBY_MEDIA',index,JSON.stringify(proof));
 }
 const denied=await (await browser.newContext({permissions:['microphone','camera']})).newPage();pages.push(denied);
 await denied.goto(accounts.url);await denied.getByLabel('Guest display name').fill('Denied visitor');await denied.getByRole('button',{name:'Join',exact:true}).click();
 await expect(pages[0].getByRole('region',{name:'Waiting room'})).toContainText('Denied visitor',{timeout:15000});
 await pages[0].getByRole('region',{name:'Waiting room'}).getByRole('button',{name:'Deny',exact:true}).click();
 await expect(denied.getByRole('alert').filter({hasText:'Your request to join was denied.'})).toBeVisible({timeout:10000});
 console.log('PILOT_DENIAL_MESSAGE_PASS');
 console.log('PILOT_GUEST_LOBBY_PASS');
}catch(error){for(const p of pages)console.log('PILOT_VISIBLE_ERROR',await p.locator('[role=alert]').allTextContents());throw error;}finally{for(const p of pages)await p.getByRole('button',{name:'Leave',exact:true}).click({timeout:1000}).catch(()=>{});await browser.close();}
