import {test,expect} from '@playwright/test';
test('fresh-grant recovery restores both audio directions without a mic toggle',async({browser})=>{
 const context=await browser.newContext({permissions:['camera','microphone']});
 const pages=[await context.newPage(),await context.newPage()];let disconnect:()=>void=()=>{};
 await pages[0].routeWebSocket('**/signal',socket=>{const server=socket.connectToServer();disconnect=()=>{server.close();socket.close({code:1001,reason:'Owned signaling fault'});};});
 try{
  const room='recovery-'+Date.now();
  for(const [i,p] of pages.entries()){
   await p.goto('http://127.0.0.1:7881?recovery=1');await p.locator('#room').fill(room);await p.locator('#subject').fill('p'+i);await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');await p.locator('#mic').click();await p.locator('#camera').click();
  }
  const progressing=async()=>{for(const p of pages){const sample=()=>p.evaluate(async()=> (window as any).jetbridge.inboundStats());await expect.poll(async()=> (await sample()).filter((s:any)=>s.bytesReceived>0).length).toBe(2);const before=await sample();await expect.poll(async()=>{const after=await sample();return before.every((s:any)=>after.some((v:any)=>v.kind===s.kind&&v.bytesReceived>s.bytesReceived));}).toBe(true);}};
  await progressing();disconnect();
  await expect(pages[0].locator('#status')).toHaveText('joined');await progressing();
 }finally{await context.close();}
});
