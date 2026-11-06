import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
const n=Number(process.env.N??100),browser=await chromium.launch({headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage']});
let aborted=false;
const pressure=()=>Object.fromEntries(['cpu','memory'].map(k=>[k,Number(readFileSync('/proc/pressure/'+k,'utf8').split('avg10=')[1].split(' ')[0])]));
const baseline=pressure();
const cgroup=()=>{try{return {memoryBytes:Number(readFileSync('/sys/fs/cgroup/memory.current','utf8')),cpu:readFileSync('/sys/fs/cgroup/cpu.stat','utf8')}}catch{return {}}};
const monitor=setInterval(async()=>{const p=pressure();console.log('GENERATOR_RESOURCE',JSON.stringify({n,pressure:p,cgroup:cgroup(),memory:readFileSync('/proc/meminfo','utf8').split('\n').filter(l=>/MemAvailable|MemFree|SwapFree/.test(l))}));if(p.memory>baseline.memory+.1||p.cpu>50||(cgroup().memoryBytes??0)>5*1024**3){aborted=true;await browser.close();}},1000);
try{
 const page=await browser.newPage();page.on('console',m=>console.log('BROWSER',m.text()));page.on('pageerror',e=>console.log('BROWSER_ERROR',String(e)));
 await page.goto('http://127.0.0.1:17898');await page.waitForFunction(()=>typeof window.probe==='function');
 const result=await page.evaluate(n=>window.probe({n,burst:20,hold:10000}),n);
 console.log('WEBRTC_RESULT',JSON.stringify(result));if(!result.pass)process.exitCode=2;
}catch(e){console.log('WEBRTC_FAILURE',JSON.stringify({n,aborted,error:String(e)}));process.exitCode=1;}
finally{clearInterval(monitor);await browser.close();}
