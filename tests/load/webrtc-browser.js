import {Device} from 'mediasoup-client';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
window.probe=async({n,burst=20,hold=10000})=>{
 const room='webrtc-'+crypto.randomUUID(), endpoints=[],times=[];
 async function endpoint(subject,publish=false){
  const started=performance.now();
  const grant=await(await fetch('/grant',{method:'POST',body:JSON.stringify({room,subject,actions:publish?['subscribe','publish_audio','publish_video','publish_screen']:['subscribe']})})).json();
  if(!grant.token)throw Error(JSON.stringify(grant));
  const ws=new WebSocket('ws://'+location.host+'/signal');let id=0;const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}}};
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  const request=(method,data={})=>new Promise((resolve,reject)=>{const key=++id;const timer=setTimeout(()=>{pending.delete(key);reject(Error(method+' timeout'));},30000);pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,data}));});
  const joined=await request('join',{...grant,protocol:1});
  const device=new Device();await device.load({routerRtpCapabilities:joined.rtpCapabilities});
  const direction=publish?'send':'recv',params=await request('createTransport',{direction});
  const sampled=!publish&&Number(subject.split('-')[1])<3;
  const transport=publish?device.createSendTransport(params):device.createRecvTransport({...params,additionalSettings:sampled?{}:{encodedInsertableStreams:true}});
  transport.on('connect',({dtlsParameters},ok,fail)=>{request('connectTransport',{transportId:transport.id,dtlsParameters}).then(ok,fail);});
  const endpoint={ws,transport,request,device,consumers:[],elements:[]};endpoints.push(endpoint);
  if(publish){
   transport.on('produce',({kind,rtpParameters},ok,fail)=>{request('produce',{transportId:transport.id,kind,rtpParameters,source:kind==='video'?'camera':'mic'}).then(ok,fail);});
   const context=new AudioContext(),osc=context.createOscillator(),destination=context.createMediaStreamDestination();osc.frequency.value=440;osc.connect(destination);osc.start();await context.resume();
   endpoint.audio=context;endpoint.osc=osc;
   const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;const ctx=canvas.getContext('2d');let frame=0;
   endpoint.timer=setInterval(()=>{ctx.fillStyle=`hsl(${frame++%360} 80% 50%)`;ctx.fillRect(0,0,1280,720);ctx.fillStyle='white';ctx.fillRect(frame%1200,100,80,80);},1000/30);
   const video=canvas.captureStream(30).getVideoTracks()[0];
   endpoint.sources=[await transport.produce({track:destination.stream.getAudioTracks()[0]}),await transport.produce({track:video,encodings:[{rid:'q',scaleResolutionDownBy:4,maxBitrate:120000},{rid:'h',scaleResolutionDownBy:2,maxBitrate:500000},{rid:'f',scaleResolutionDownBy:1,maxBitrate:1800000}]})];
  }else{
   for(const source of endpoints[0].sources){
    const params=await request('consume',{transportId:transport.id,producerId:source.id,rtpCapabilities:device.rtpCapabilities});
    const consumer=await transport.consume(params);endpoint.consumers.push(consumer);
    if(!sampled){const {readable}=consumer.rtpReceiver.createEncodedStreams();void readable.pipeTo(new WritableStream({write(){}})).catch(()=>{});}
    await request('resume',{consumerId:consumer.id});
    if(Number(subject.split('-')[1])<3){const element=document.createElement(consumer.kind==='video'?'video':'audio');element.autoplay=true;element.srcObject=new MediaStream([consumer.track]);document.body.append(element);await element.play();endpoint.elements.push(element);}
   }
   times.push(performance.now()-started);
  }
  return endpoint;
 }
 const sample=async()=>Promise.all(endpoints.slice(1).map(async(e,i)=>({receiver:i,paths:await Promise.all(e.consumers.map(async c=>{
  const report=await c.getStats();const inbound=[...report.values()].find(s=>s.type==='inbound-rtp');
  return {producer:c.producerId,kind:c.kind,...inbound};
 }))})));
 try {
  await endpoint('publisher',true);
  for(let offset=0;offset<n;offset+=burst){
   await Promise.all(Array.from({length:Math.min(burst,n-offset)},(_,j)=>endpoint('receiver-'+(offset+j))));
   const sorted=[...times].sort((a,b)=>a-b);console.log('JOIN_PROGRESS',JSON.stringify({n,joined:times.length,p50:sorted[Math.floor(sorted.length*.5)],p95:sorted[Math.floor(sorted.length*.95)],max:sorted.at(-1)}));
  }
  await wait(3000);const before=await sample();await wait(hold);const after=await sample();
  const intervals=after.flatMap(e=>e.paths.map(p=>{const b=before[e.receiver].paths.find(q=>q.producer===p.producer);return {receiver:e.receiver,producer:p.producer,kind:p.kind,ssrc:p.ssrc,startTimestamp:b.timestamp,endTimestamp:p.timestamp,received:p.packetsReceived-b.packetsReceived,lost:p.packetsLost-b.packetsLost,energy:p.totalAudioEnergy-b.totalAudioEnergy,frames:p.framesDecoded-b.framesDecoded,intervalFps:(p.framesDecoded-b.framesDecoded)/((p.timestamp-b.timestamp)/1000),fps:p.framesPerSecond,width:p.frameWidth,height:p.frameHeight};}));
  const invalid=intervals.filter(p=>!(p.received>0)||p.lost>0||(p.receiver<3&&(p.kind==='audio'?!(p.energy>0):!(p.intervalFps>=27&&p.width===1280&&p.height===720))));
  times.sort((a,b)=>a-b);
  return {n,burst,publishers:1,publishedSources:2,holdMs:hold,joinIncludesGrantAndMediaMs:{p50:times[Math.floor(n*.5)],p95:times[Math.floor(n*.95)],max:times.at(-1)},intervals,invalid,pass:invalid.length===0};
 }finally{
  for(const e of endpoints){e.transport.close();e.ws.close();clearInterval(e.timer);e.osc?.stop();await e.audio?.close();for(const el of e.elements)el.remove();}
 }
};
