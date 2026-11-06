import {test,expect} from '@playwright/test';

test('SDK repairs a dropped roster departure without retaining a ghost connection',async({browser})=>{
 const context=await browser.newContext(),a=await context.newPage(),b=await context.newPage();
 const room='roster-sdk-'+Date.now();
 try{
  await a.addInitScript(()=>{
   const Native=WebSocket,w=window as any;
   w.WebSocket=class extends Native {
    set onmessage(fn:any){super.onmessage=(e:MessageEvent)=>{const m=JSON.parse(e.data);if(w.dropRoster&&m.event==='rosterDelta'){w.dropRoster=false;return;}fn?.call(this,e);};}
    get onmessage(){return super.onmessage;}
   };
  });
  for(const [page,subject] of [[a,'a'],[b,'b']] as const){
   await page.goto('http://127.0.0.1:7881');
   if(page===a)await page.evaluate(()=>{(window as any).jetbridge.onParticipants=(ps:any)=>(window as any).roster=ps;});
   await page.locator('#room').fill(room);await page.locator('#subject').fill(subject);await page.locator('#join').click();await expect(page.locator('#status')).toHaveText('joined');
  }
  await expect.poll(()=>a.evaluate(()=>(window as any).roster?.length)).toBe(2);
  const old=await a.evaluate(()=>(window as any).roster.find((p:any)=>p.subject==='b').connection);
  await a.evaluate(()=>(window as any).dropRoster=true);
  await b.evaluate(()=>(window as any).jetbridge.leave());
  await expect.poll(()=>a.evaluate(()=>(window as any).dropRoster)).toBe(false);
  await b.reload();await b.locator('#room').fill(room);await b.locator('#subject').fill('b');await b.locator('#join').click();await expect(b.locator('#status')).toHaveText('joined');
  await expect.poll(()=>a.evaluate(()=>(window as any).roster.map((p:any)=>p.subject).sort())).toEqual(['a','b']);
  await expect.poll(()=>a.evaluate(old=>(window as any).roster.some((p:any)=>p.connection===old),old)).toBe(false);
 }finally{await context.close();}
});
