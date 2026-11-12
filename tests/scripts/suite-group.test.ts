import {test,expect,chromium} from '@playwright/test';
import {readFileSync} from 'node:fs';
for(const size of [3,6])test(`pilot login and group tiles at ${size}`,async()=>{
 test.setTimeout(45000);
 const state=JSON.parse(readFileSync('.dev/suite-pilot/private/accounts.json','utf8'));
 const extra=JSON.parse(readFileSync('.dev/suite-pilot/private/group-accounts.json','utf8'));
 const browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
 const pages=[];
 try {
  for(const [user,password] of Object.entries({...state.accounts,...extra}).slice(0,size)){
   const page=await browser.newPage();pages.push(page);page.on('response',async response=>{if(response.url().endsWith('/internal_sdk.join'))console.log('PILOT_ADMISSION',response.status());});await page.goto(state.url);
   await page.locator('#login_email').fill(user);await page.locator('#login_password').fill(String(password));await page.getByRole('button',{name:'Continue',exact:true}).click();
   console.log('PILOT_LOGIN',JSON.stringify({size,index:pages.length,url:page.url()}));
   await expect(page.getByRole('heading',{name:'Group call',exact:true})).toBeVisible({timeout:5000}).catch(async error=>{console.error('PILOT_LOGIN_FAILURE',await page.locator('body').innerText());throw error;});
   await page.getByRole('button',{name:'Join',exact:true}).click();
   await page.getByRole('button',{name:'Enable microphone',exact:true}).click({timeout:5000});await page.getByRole('button',{name:'Enable camera',exact:true}).click({timeout:5000});
   console.log('PILOT_JOIN',size,pages.length);
  }
  for(const [receiver,page] of pages.entries()){
   await expect(page.getByRole('region',{name:'Participant grid'}).locator('article')).toHaveCount(size);
   await expect.poll(()=>page.locator('video').evaluateAll((els:HTMLVideoElement[])=>els.filter(v=>v.videoWidth>0&&!v.paused).length)).toBe(size);
   const before=await page.locator('video').evaluateAll((els:HTMLVideoElement[])=>els.map(v=>v.getVideoPlaybackQuality().totalVideoFrames));
   await page.waitForTimeout(1000);
   const after=await page.locator('video').evaluateAll((els:HTMLVideoElement[])=>els.map(v=>v.getVideoPlaybackQuality().totalVideoFrames));
   expect(after.every((v,i)=>v>before[i])).toBe(true);
   console.log('PILOT_GROUP_RESULT',JSON.stringify({size,receiver,videoFramesBefore:before,videoFramesAfter:after}));
  }
 }catch(error){for(const p of pages)console.log('PILOT_FAILURE_PAGE',await p.locator('body').innerText());throw error;}finally{for(const page of pages)await page.getByRole('button',{name:'Leave',exact:true}).click({timeout:2000}).catch(()=>{});await browser.close();}
});
