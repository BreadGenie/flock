import {test, expect, type Page} from '@playwright/test';
const demo='http://127.0.0.1:7881';
async function join(page: Page, room: string, subject: string) {
  await page.goto(demo);
  await page.locator('#room').fill(room);
  await page.locator('#subject').fill(subject);
  await page.locator('#join').click();
  await expect(page.locator('#status')).toHaveText('joined');
}
async function flowing(page: Page) {
  const sample=()=>page.evaluate(async()=> (window as any).jetbridge.inboundStats());
  await expect.poll(async()=> (await sample()).filter((s:any)=>s.bytesReceived>0).length).toBe(2);
  const before=await sample();
  await expect.poll(async()=> {
    const after=await sample();
    return before.every((s:any)=>after.some((v:any)=>v.kind===s.kind && v.bytesReceived>s.bytesReceived));
  }).toBe(true);
}
test('failed readiness rolls back and retries before announcing flowing media',async({browser})=>{
  const context=await browser.newContext({permissions:['camera','microphone']});
  const a=await context.newPage(), b=await context.newPage();
  let rejected=false;
  await b.routeWebSocket('**/signal',socket=>{
    const server=socket.connectToServer(); const resumes=new Set<number>();
    socket.onMessage(raw=>{const m=JSON.parse(String(raw));if(m.method==='resume')resumes.add(m.id);server.send(raw);});
    server.onMessage(raw=>{
      const m=JSON.parse(String(raw));
      if(resumes.has(m.id)&&!rejected){rejected=true;socket.send(JSON.stringify({id:m.id,error:{code:'temporary_failure',message:'Injected lost readiness acknowledgement'}}));}
      else socket.send(raw);
    });
  });
  try{
    const room='readiness-'+Date.now();await join(a,room,'a');await join(b,room,'b');
    await a.locator('#mic').click();await a.locator('#camera').click();
    await expect.poll(()=>rejected).toBe(true);
    await flowing(b);await expect(b.locator('#status')).toHaveText('joined');
  }finally{await context.close();}
});
