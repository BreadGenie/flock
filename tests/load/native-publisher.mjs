import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage']});
console.log('PUBLISHER_BROWSER_VERSION',browser.version());
const base=process.env.PUBLISHER_URL??'http://127.0.0.1:7898';
const profile=process.env.WORKLOAD_PROFILE??'baseline';
console.log('WORKLOAD_PROFILE',profile);
const room=await(await fetch(base+'/room')).text(),pages=[];
for(let i=0;i<Number(process.env.PUBLISHERS??1);i++){
 const page=await browser.newPage();pages.push(page);
 page.on('console',m=>{if(m.text().startsWith('PUBLISHER_AUTHORITY'))console.log(m.text())});
 page.on('pageerror',e=>console.error(String(e)));
 await page.goto(base);await page.waitForFunction(()=>typeof window.startProbe==='function');
 await page.evaluate(({room,i,profile})=>window.startProbe({room,publisher:true,publisherSubject:'publisher-'+i,...(profile==='decision0009'?{microphone:i<8,camera:true,screen:i<2}:profile==='sparse-microphones'?{microphone:true,camera:false,microphoneGain:i<3?1:.000001}:{})}),{room,i:i+Number(process.env.PUBLISHER_OFFSET??0),profile});
 console.log('PUBLISHER_ADMITTED',i+Number(process.env.PUBLISHER_OFFSET??0));
}
console.log('PUBLISHER_READY',room,'publishers',pages.length);
const timer=setInterval(async()=>{try{console.log('PUBLISHER_STATS',JSON.stringify(await Promise.all(pages.map(async(page,i)=>(await page.evaluate(()=>window.controller.senderStats())).map(source=>({...source,publisher:i+Number(process.env.PUBLISHER_OFFSET??0)}))))))}catch{}},5000);
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,async()=>{clearInterval(timer);await browser.close();process.exit()});
