import {test,expect} from '@playwright/test';
import {observeReceiveEpochs,sampleInbound} from './progress';
import {readFileSync} from 'node:fs';
const relay=process.env.RENEWAL_ICE!=='all';
test(`${relay?'forced relay':'direct'} keeps both media directions through two authority and credential renewals`,async({browser})=>{
 test.setTimeout(65000);
 const context=await browser.newContext({permissions:browser.browserType().name()==='firefox'?[]:['camera','microphone']});
 await observeReceiveEpochs(context);
 const secret=JSON.parse(readFileSync('.dev/data/backend-alpha.json','utf8')).secret;
 const room='renewal-'+Date.now();
 const pages=[await context.newPage(),await context.newPage()];
 const allocations=[new Set<number>(),new Set<number>()];
 const connections=[new Set<string>(),new Set<string>()];
 const epochs=[0,0]; const usernames=[new Set<string>(),new Set<string>()];
 try{
 for(const [i,p] of pages.entries()){
  await p.route('**/join-token',async route=>{
   const data=route.request().postDataJSON();
   const response=await fetch('http://127.0.0.1:7880/v1/grants',{method:'POST',headers:{authorization:`Bearer ${secret}`},body:JSON.stringify({...data,ttl:300})});
   await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  });
  await p.routeWebSocket('**/signal',socket=>{
   const server=socket.connectToServer();const renews=new Set<number>();
   socket.onMessage(raw=>{const m=JSON.parse(String(raw));if(m.method==='renew')renews.add(m.id);server.send(raw);});
   server.onMessage(raw=>{const m=JSON.parse(String(raw));if(m.result?.connection)connections[i].add(m.result.connection);if(m.result?.iceServers?.[0])usernames[i].add(m.result.iceServers[0].username);if(renews.has(m.id)&&m.result)epochs[i]++;socket.send(raw);});
  });
  await p.goto('http://127.0.0.1:7881?recovery=1&ice='+(relay?'relay':'all')+'&turn='+(process.env.TEST_TURN??'udp'));
  await p.locator('#room').fill(room);await p.locator('#subject').fill('p'+i);await p.locator('#join').click();await expect(p.locator('#status')).toHaveText('joined');await p.locator('#mic').click();await p.locator('#camera').click();
 }
 // Exercise two real renewals without scheduling a third reconstruction inside
 // a fixed-identity media proof. Automatic scheduling is covered separately.
 for(let cycle=1;cycle<=2;cycle++){
  await Promise.all(pages.map(p=>p.evaluate(()=>(window as any).jetbridge.renew())));
  await expect.poll(()=>Math.min(...epochs),{timeout:20000}).toBeGreaterThanOrEqual(cycle);
  for(const [i,p] of pages.entries()){
   const sample=()=>sampleInbound(p);
   await expect.poll(async()=> (await sample()).filter((s:any)=>s.bytesReceived>0 && (s.kind!=="video" || s.framesDecoded>0)).length).toBe(2);
   const before=await sample();await expect.poll(async()=>{const after=await sample();return before.every((s:any)=>after.some((v:any)=>v.producerId===s.producerId&&v.bytesReceived>s.bytesReceived&&(v.kind!=="video"||v.framesDecoded>s.framesDecoded)&&(typeof s.totalAudioEnergy!=="number"||v.totalAudioEnergy>s.totalAudioEnergy)));}).toBe(true);
   const pairs=await p.evaluate(async()=> (window as any).jetbridge.selectedCandidates());
   expect(pairs).toHaveLength(2);for(const pair of pairs){if(relay)expect(pair.local.candidateType).toBe('relay');else expect(pair.local.candidateType).not.toBe('relay');allocations[i].add(pair.local.port);}
  }
 }
 for(let i=0;i<2;i++){expect(connections[i].size).toBe(1);expect(allocations[i].size).toBeGreaterThanOrEqual(4);}
 expect(usernames[0].size).toBeGreaterThanOrEqual(3);expect(usernames[1].size).toBeGreaterThanOrEqual(3);
 }finally{await context.close();}
});
