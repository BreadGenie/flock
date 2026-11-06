import {repoRoot} from '../../packages/server/src/paths.js';
import {resolve} from 'node:path';
import {test,expect} from '@playwright/test';
import {readFileSync,readlinkSync} from 'node:fs';
test('SIGSTOP gateway cannot extend native participant forwarding deadline',async({browser})=>{
  test.skip(process.env.RUN_AUTHORITY_FAULT !== '1','opt-in process fault against own local stack');
  const server=`http://127.0.0.1:${process.env.SERVER_PORT ?? 7880}`;
  const demo=`http://127.0.0.1:${process.env.DEMO_PORT ?? 7881}`;
  const ttl=Number(process.env.FAULT_AUTHORITY_TTL ?? 10);
  const observe=Number(process.env.FAULT_OBSERVE_MS ?? 12000);
  const bound=Math.min(ttl*1000,60000);
  test.setTimeout(observe+18000);
  const pid=Number(readFileSync(resolve(repoRoot,'.dev/server.pid'),'utf8'));
  expect(readFileSync(`/proc/${pid}/cmdline`,'utf8')).toContain('packages/server/dist/index.js');
  expect(pid).toBeGreaterThan(1);
  expect(readlinkSync(`/proc/${pid}/cwd`)).toBe(resolve(repoRoot));
  const started=readFileSync(`/proc/${pid}/stat`,'utf8').split(') ')[1].split(' ')[19];
  const signal=(kind:NodeJS.Signals)=>{
    expect(readFileSync(`/proc/${pid}/stat`,'utf8').split(') ')[1].split(' ')[19]).toBe(started);
    expect(readlinkSync(`/proc/${pid}/cwd`)).toBe(resolve(repoRoot));
    process.kill(pid,kind);
  };
  const credential=JSON.parse(readFileSync(resolve(process.env.JETBRIDGE_DATA_DIR ?? resolve(repoRoot,'.dev/data'),'backend-alpha.json'),'utf8'));
  const context=await browser.newContext({permissions:['camera','microphone']});
  const pages=[await context.newPage(),await context.newPage()];
  const room='fault-'+Date.now();
  let stopped=false;
  try {
    for (const [i,page] of pages.entries()) {
      const res=await fetch(server+'/v1/grants',{method:'POST',headers:{authorization:`Bearer ${credential.secret}`},body:JSON.stringify({room,subject:`fault${i}`,ttl})});
      const grant=await res.json();
      await page.goto(demo);
      await page.evaluate(async({grant,server})=>{
        const call=(window as any).jetbridge;
        await call.connect(server.replace('http:','ws:')+'/signal');
        await call.join(grant);
        await call.publishCamera();
      },{grant,server});
    }
    const bytes=()=>pages[1].evaluate(async()=> (await (window as any).jetbridge.inboundStats()).reduce((n:number,s:any)=>n+s.bytesReceived,0));
    // SDK camera method names are verified by the ordinary browser suite.
    await expect.poll(bytes).toBeGreaterThan(0);
    const start=Date.now();
    signal('SIGSTOP'); stopped=true;
    const samples: {ms:number;bytes:number}[]=[];
    while(Date.now()-start<observe) { samples.push({ms:Date.now()-start,bytes:await bytes()}); await new Promise(r=>setTimeout(r,250)); }
    const last=samples.at(-1)!;
    const lastIncrease=samples.filter((v,i)=>i>0 && v.bytes>samples[i-1].bytes).at(-1);
    expect(last.bytes).toBeGreaterThan(0);
    expect(samples.filter(s=>s.ms>bound).every(s=>s.bytes===last.bytes)).toBe(true);
    console.log('SIGSTOP evidence',JSON.stringify({pid,ttl,bound,lastIncrease,final:last,samples}));
    expect(readFileSync(`/proc/${pid}/status`,'utf8')).toMatch(/State:\s+T/);
  } finally {
    if(stopped) signal('SIGCONT');
    await context.close();
  }
});
