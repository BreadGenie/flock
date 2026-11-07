import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';

test('group join prepares existing media within three seconds when receive negotiation is slow',async({browser})=>{
 test.setTimeout(45000);
 const context=await browser.newContext(),pages=[],room='join-group-'+randomUUID();
 try{
  for(let i=0;i<7;i++){
   const page=await context.newPage();pages.push(page);
   if(i===6)await page.addInitScript(()=>{
    const setLocal=RTCPeerConnection.prototype.setLocalDescription;
    RTCPeerConnection.prototype.setLocalDescription=async function(...args){if(args[0]?.type==='answer')await new Promise(r=>setTimeout(r,350));return setLocal.apply(this,args);};
   });
   await page.goto('http://127.0.0.1:7881');await page.locator('#room').fill(room);await page.locator('#subject').fill('publisher-'+i);
   await page.evaluate(()=>{const w=window as any,join=w.jetbridge.join.bind(w.jetbridge);w.jetbridge.join=async(...args:any[])=>{const at=performance.now();try{await join(...args);w.groupJoined={ok:true,ms:performance.now()-at,inventory:await w.jetbridge.mediaInventory()};}catch(error:any){w.groupJoined={ok:false,code:error.code,ms:performance.now()-at};throw error;}};});
   await page.locator('#join').click();
   await expect.poll(()=>page.evaluate(()=>(window as any).groupJoined?.ok),{timeout:5000}).toBe(true);
   const joined=await page.evaluate(()=>(window as any).groupJoined);
   expect(joined.ms).toBeLessThan(3000);
   if(i<6){await page.locator('#mic').click();await page.locator('#camera').click();await expect.poll(()=>page.evaluate(()=>{const t=(window as any).jetbridge.localTracks();return !!t.mic&&!!t.camera;})).toBe(true);}
   else{expect(joined.inventory.consumers.filter((c:any)=>c.preferredLayers)).toHaveLength(6);console.log('GROUP_JOIN_NEGOTIATION_PROOF',JSON.stringify(joined));}
  }
 }finally{for(const page of pages)await page.locator('#leave').click({timeout:1000}).catch(()=>{});await context.close();}
});
