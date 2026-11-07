import {test,expect} from '@playwright/test';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
test('one Worker death restores its participants within ten seconds while unaffected exact media keeps flowing',async({browser})=>{
 test.setTimeout(30000);
 const child=spawn(process.execPath,['tests/fixtures/sharded-host.mjs'],{env:{...process.env,TURN_SECRET_FILE:process.cwd()+'/.dev/data/turn-secret',TURN_URLS:'turn:127.0.0.1:3478?transport=udp'},stdio:['ignore','pipe','pipe']});
 let childError='';child.stderr.on('data',s=>{childError+=s;});
 const context=await browser.newContext(),pages:any[]=[];
 const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 const health=async()=>await(await fetch('http://127.0.0.1:7859/health')).json();
 try{
  await new Promise<void>((resolve,reject)=>{child.stdout.on('data',s=>{if(String(s).includes('signaling ready'))resolve();});child.once('exit',()=>reject(Error(childError)));});
  const room='sharded-'+Date.now();
  for(let i=0;i<4;i++){
   const page=await context.newPage();pages.push(page);
   await page.route('**/config',r=>r.fulfill({json:{signaling:'ws://127.0.0.1:7859/signal'}}));
   await page.route('**/join-token',async r=>{const b=JSON.parse(r.request().postData()!);const response=await fetch('http://127.0.0.1:7859/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({...b,actions:i<2?['publish_audio']:['subscribe']})});await r.fulfill({status:response.status,json:await response.json()});});
   await page.goto('http://127.0.0.1:7881?recovery=1');
   if(i<2)await page.evaluate(()=>{const ctx=new AudioContext(),osc=ctx.createOscillator(),gain=ctx.createGain(),dest=ctx.createMediaStreamDestination();gain.gain.value=.1;osc.connect(gain).connect(dest);osc.start();navigator.mediaDevices.getUserMedia=async()=>{await ctx.resume();return dest.stream.clone();};});
   await page.locator('#room').fill(room);await page.locator('#subject').fill('shard-'+i);await page.locator('#join').click();await expect(page.locator('#status')).toHaveText('joined');
   if(i<2)await page.locator('#mic').click();
  }
  const samples=async(page:any)=>page.evaluate(async()=>(window as any).jetbridge.inboundStats());
  for(const page of pages.slice(2))await expect.poll(async()=>(await samples(page)).filter((s:any)=>s.bytesReceived>0).length,{timeout:8000}).toBe(2);

  const lost=(await pages[0].evaluate(async()=>(window as any).jetbridge.mediaInventory())).producers[0].id;
  const source=(await pages[1].evaluate(async()=>(window as any).jetbridge.mediaInventory())).producers[0].id;
  const before=(await samples(pages[3])).find((s:any)=>s.producerId===source);
  expect(before.bytesReceived).toBeGreaterThan(0);
  const old=(await health()).workers[0];
  expect(Number(readFileSync(`/proc/${old.pid}/stat`,'utf8').split(') ')[1].split(' ')[1])).toBe(child.pid);
  const began=Date.now(),windows:any[]=[];
  process.kill(old.pid,'SIGKILL');
  let previous=before.bytesReceived,recovered=false;
  while(Date.now()-began<10000){
   expect(child.exitCode,childError).toBeNull();
   await pages[3].waitForTimeout(200);
   const exact=(await samples(pages[3])).find((s:any)=>s.producerId===source);
   expect(exact?.consumerId).toBe(before.consumerId);expect(exact.bytesReceived).toBeGreaterThan(previous);previous=exact.bytesReceived;
   const current=await samples(pages[2]);
   windows.push({ms:Date.now()-began,producerId:source,consumerId:exact.consumerId,bytes:exact.bytesReceived});
   const receiver=await samples(pages[3]);
   if(current.some((s:any)=>s.producerId===source&&s.bytesReceived>0)&&receiver.some((s:any)=>s.producerId!==source&&s.producerId!==lost&&s.bytesReceived>0)&&await pages[0].locator('#status').textContent()==='joined'&&await pages[2].locator('#status').textContent()==='joined'){expect(receiver.some((s:any)=>s.producerId===lost)).toBe(false);recovered=true;break;}
  }
  expect(recovered).toBe(true);const recoveryMs=Date.now()-began;expect(recoveryMs).toBeLessThan(10000);
  for(let i=0;i<3;i++){await pages[3].waitForTimeout(250);const exact=(await samples(pages[3])).find((s:any)=>s.producerId===source);expect(exact.consumerId).toBe(before.consumerId);expect(exact.bytesReceived).toBeGreaterThan(previous);previous=exact.bytesReceived;}
  const after=await health();expect(after.workers[0].pid).not.toBe(old.pid);
  console.log('WORKER_FAILURE_PROOF',JSON.stringify({recoveryMs,oldPid:old.pid,newPid:after.workers[0].pid,unaffected:windows}));
 }finally{await context.close();if(child.exitCode===null){const done=once(child,'exit');child.kill('SIGTERM');await done;}}
});
