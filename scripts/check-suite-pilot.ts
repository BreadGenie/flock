// Verify the actual persistent local pilot. Never print account credentials.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {chromium,expect} from '@playwright/test';
import {checkDecodedAudio,checkMovingVideo,writeTone} from '../docs/suite-adapter-assets/decoded-media.js';
execFileSync('python3',['scripts/check-suite-pilot-assets.py'],{stdio:'inherit'});
const root=resolve('.dev/suite-pilot');
const state=JSON.parse(readFileSync(root+'/private/accounts.json','utf8'));
const tone=root+'/private/check-tone.wav';writeTone(tone);
const browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+tone]});
const pages=[];
try{
 for(const [user,password] of Object.entries(state.accounts)){
  const context=await browser.newContext({permissions:['microphone','camera']});
  if(process.env.PILOT_CHECK_ICE==='relay')await context.addInitScript(()=>{
   const Native=window.RTCPeerConnection,peers:RTCPeerConnection[]=[];(window as any).__pilotPeers=peers;
   window.RTCPeerConnection=class extends Native {
    constructor(config?:RTCConfiguration){super({...config,iceTransportPolicy:'relay'});peers.push(this);}
    setConfiguration(config:RTCConfiguration){super.setConfiguration({...config,iceTransportPolicy:'relay'});}
   };
  });
  const page=await context.newPage();pages.push(page);
  const roomUrl=new URL(state.url);await page.goto(roomUrl.origin+'/login?redirect-to='+encodeURIComponent(roomUrl.pathname));
  await page.locator('#login_email').fill(user);
  await page.locator('#login_password').fill(String(password));
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await expect(page.getByRole('button',{name:'Join',exact:true})).toBeVisible({timeout:20000});
  await page.getByRole('button',{name:'Join',exact:true}).click();
  await page.getByRole('button',{name:'Enable microphone',exact:true}).click();
  await page.getByRole('button',{name:'Enable camera',exact:true}).click();
 }
 for(let i=0;i<pages.length;i++){
  console.log('PERSISTENT_PILOT_AUDIO',i,JSON.stringify(await checkDecodedAudio(pages[i])));
  console.log('PERSISTENT_PILOT_VIDEO',i,JSON.stringify(await checkMovingVideo(pages[i])));
  if(process.env.PILOT_CHECK_ICE==='relay'){
   const protocols=await pages[i].evaluate(async()=>Promise.all(((window as any).__pilotPeers as RTCPeerConnection[]).filter(pc=>pc.connectionState==='connected').map(async pc=>{
    const stats=await pc.getStats();const transport=[...stats.values()].find(s=>s.type==='transport'&&s.selectedCandidatePairId);const pair=transport&&stats.get(transport.selectedCandidatePairId),local=pair&&stats.get(pair.localCandidateId);
    return local?.relayProtocol;
   })));
   expect(protocols).toHaveLength(2);for(const protocol of protocols)expect(['udp','tcp']).toContain(protocol);
   console.log('PERSISTENT_PILOT_FORCED_RELAY',i,JSON.stringify(protocols));
  }
 }
 for(const page of pages){await page.getByRole('button',{name:'Leave',exact:true}).click();await expect(page.getByRole('button',{name:'Join',exact:true})).toBeEnabled({timeout:15000});}
 console.log('PERSISTENT_PILOT_LOGIN_AND_CALL_PASS');
}finally{
 for(const page of pages){if(!page.isClosed())await page.getByRole('button',{name:'Leave',exact:true}).click({timeout:1000}).catch(()=>{});}
 await browser.close();
}
