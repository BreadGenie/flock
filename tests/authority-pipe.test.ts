import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as mediasoup from 'mediasoup';
import dgram from 'node:dgram';
import {bootMs,deadlines,pipeStreamDeadlines,verifyNative} from '../packages/server/src/authority/native.js';
const wait=(ms:number)=>new Promise(r=>setTimeout(r,ms));
test('pipe packet ingress and egress start fail closed',async()=>{
 const worker=await mediasoup.createJetbridgeWorker(verifyNative());
 const sender=dgram.createSocket('udp4'),sink=dgram.createSocket('udp4');
 let timer:ReturnType<typeof setInterval>|undefined;
 try{
  await new Promise<void>(r=>sender.bind(0,'127.0.0.1',r));
  await new Promise<void>(r=>sink.bind(0,'127.0.0.1',r));
  const router=await worker.createRouter({mediaCodecs:[{kind:'audio',mimeType:'audio/opus',clockRate:48000,channels:2}]});
  const input=await router.createPipeTransport({listenInfo:{protocol:'udp',ip:'127.0.0.1'}});
  const output=await router.createPipeTransport({listenInfo:{protocol:'udp',ip:'127.0.0.1'}});
  await input.connect({ip:'127.0.0.1',port:sender.address().port});
  await output.connect({ip:'127.0.0.1',port:sink.address().port});
  const producer=await input.produce({kind:'audio',rtpParameters:{codecs:[{mimeType:'audio/opus',payloadType:111,clockRate:48000,channels:2}],encodings:[{ssrc:12345}]}});
  const consumer=await output.consume({producerId:producer.id});
  let packets=0,seq=0;sink.on('message',p=>{if((p[1]&127)<64|| (p[1]&127)>95)packets++;});
  timer=setInterval(()=>{const p=Buffer.alloc(15);p[0]=0x80;p[1]=111;p.writeUInt16BE(seq++%65536,2);p.writeUInt32BE(seq*960,4);p.writeUInt32BE(12345,8);p.set([0xf8,0xff,0xfe],12);sender.send(p,input.tuple.localPort,'127.0.0.1');},10);
  await wait(150);
  assert.equal(packets,0,'unarmed PipeTransport forwarded RTP');
  await deadlines(input,bootMs()+2000,bootMs()+2000);
  await deadlines(output,bootMs()+2000,bootMs()+2000);
  // Streams are independently gated; transport authority cannot authorize a publication.
  await wait(150);
  assert.equal(packets,0,'unarmed pipe stream forwarded RTP');
  await pipeStreamDeadlines(input,producer.id,bootMs()+2000,bootMs()+2000,bootMs()+2000);
  await wait(100);assert.equal(packets,0,'unarmed pipe Consumer forwarded RTP');
  await pipeStreamDeadlines(output,consumer.id,bootMs()+2000,bootMs()+2000,bootMs()+2000);
  const forwardingDeadline=bootMs()+1000;
  while(packets<=5&&bootMs()<forwardingDeadline)await wait(10);
  assert.ok(packets>5,'armed pipe streams did not forward RTP');
 }finally{if(timer)clearInterval(timer);sender.close();sink.close();worker.close();}
});

// Node is stopped, while the native Workers and the independent packet sender
// continue. Observations cross the UDP seam; no JS timer can enforce expiry.
const expiryCases:[string,string,number?][]=[
 ...[0,1,2,3].flatMap(i=>['authority','lease'].map((b):[string,string]=>[`transport-${i}`,b])),
 ...[0,1,2,3].flatMap(i=>['authority','sourceLease','destinationLease'].map((b):[string,string]=>[`stream-${i}`,b])),
 ['transport-1','lease',250],
];
for(const [target,bound,receiverDelayOverride] of expiryCases)test(`SIGSTOP: ${target} ${bound} stops pipe packets and rejects late renewal${receiverDelayOverride?' with delayed receiver callbacks':''}`,{timeout:10000},async()=>{
 const {fork}=await import('node:child_process');
 const {once}=await import('node:events');
 const child=fork(new URL('./fixtures/pipe-authority-host.ts',import.meta.url),[],{execArgv:['--import','tsx'],stdio:['ignore','pipe','pipe','ipc']});
 const sender=dgram.createSocket('udp4'),sink=dgram.createSocket('udp4');
 let timer:ReturnType<typeof setInterval>|undefined,stopped=false,error='';
 const observerTimers=new Set<ReturnType<typeof setTimeout>>();
 child.stderr!.on('data',s=>error+=s);
 const next=()=>new Promise<any>((resolve,reject)=>{
  const message=(m:any)=>{child.off('exit',exit);resolve(m);};
  const exit=()=>{child.off('message',message);reject(new Error(`fixture exited: ${error}`));};
  child.once('message',message);child.once('exit',exit);
 });
 const request=async(message:any)=>{const result=next();child.send(message);return result;};
 try{
  const ready=await next();assert.ok(ready.ready);
  await new Promise<void>(r=>sender.bind(0,'127.0.0.1',r));
  await new Promise<void>(r=>sink.bind(0,'127.0.0.1',r));
  const connected=await request({op:'connect',sender:sender.address().port,sink:sink.address().port});assert.ok(connected.ok,connected.error);
  // Establish forwarding before spending the short deadline. Packet setup and
  // receiver callback scheduling are not native expiry measurements.
  const prepared=await request({op:'arm',target,bound,duration:20000});assert.ok(prepared.ok,prepared.error);
  let packets=0,lastPacket=0,lastOrigin=0,seq=0,unaffected=0,arrivedPackets=0,afterArm=0,armOrigin=Infinity;
  const receiverDelay=receiverDelayOverride??Number(process.env.PIPE_RECEIVER_SCHEDULING_DELAY_MS??(process.env.PIPE_RECEIVER_SCHEDULING_FAULT==='1'?100:0));
  sink.on('message',p=>{if((p[0]>>6)===2&&!(p[1]>=192&&p[1]<=223)&&p.readUInt32BE(8)===connected.ssrcs[0])arrivedPackets++;const observe=()=>{if((p[0]>>6)===2 && !(p[1]>=192 && p[1]<=223)){if(p.readUInt32BE(8)===connected.ssrcs[0]){packets++;lastPacket=bootMs();const origin=Number(p.readBigUInt64BE(p.length-8));lastOrigin=Math.max(lastOrigin,origin);if(origin>armOrigin)afterArm++;}else if(p.readUInt32BE(8)===connected.ssrcs[1])unaffected++;}};if(receiverDelay){const timer=setTimeout(()=>{observerTimers.delete(timer);observe();},receiverDelay);observerTimers.add(timer);}else observe();});
  timer=setInterval(()=>{const p=Buffer.alloc(23);p[0]=0x80;p[1]=111;p.writeUInt16BE(seq++%65536,2);p.writeUInt32BE(seq*960,4);p.writeUInt32BE(12345,8);p.set([0xf8,0xff,0xfe],12);p.writeBigUInt64BE(BigInt(bootMs()),15);sender.send(p,ready.port,'127.0.0.1');const other=Buffer.from(p);other.writeUInt32BE(23456,8);sender.send(other,ready.port,'127.0.0.1');},10);
  const positiveStarted=bootMs();
  while(packets<=5&&bootMs()-positiveStarted<3000)await wait(10);
  assert.ok(packets>5,'positive cross-Worker RTP control before short deadline');
  const armStarted=bootMs(),armed=await request({op:'arm',target,bound,duration:700});assert.ok(armed.ok,armed.error);const armReceived=bootMs();armOrigin=armReceived;
  while(afterArm<=5&&bootMs()<armed.deadline-100)await wait(10);
  console.log('PIPE_POSITIVE_WINDOW',JSON.stringify({target,bound,armStarted,armReceived,positiveStarted,observed:bootMs(),deadline:armed.deadline,packets,afterArm,arrivedPackets,unaffected,lastPacket,lastOrigin,receiverDelay}));
  assert.ok(afterArm>5,'positive cross-Worker RTP control under short deadline');
  assert.ok(bootMs()<armed.deadline,'Short deadline expired before SIGSTOP');
  child.kill('SIGSTOP');stopped=true;
  // Drain only the explicitly injected observer delay; source timestamps must
  // still obey the exact unchanged native deadline below.
  await wait(750+receiverDelay);
  const atDeadline=packets,unaffectedAtDeadline=unaffected;await wait(150);
  if(target.startsWith('stream'))assert.ok(unaffected>unaffectedAtDeadline+5,'unexpired publication on shared pipe stopped');
  assert.equal(packets,atDeadline,'pipe RTP continued past deadline while Node stopped');
  assert.ok(lastOrigin<=armed.deadline,`last source timestamp ${lastOrigin}, deadline ${armed.deadline}, receive callback ${lastPacket}`);
  child.kill('SIGCONT');stopped=false;
  const renewal=await request({op:'renew',target});assert.equal(renewal.ok,false);assert.match(renewal.error,/jetbridge_deadline_expired/);
  await wait(100);assert.equal(packets,atDeadline,'late renewal revived pipe');
  console.log(JSON.stringify({target,bound,packets,deadline:armed.deadline,lastPacket,lastOrigin,lateRenewal:renewal.error,ssrcs:connected.ssrcs,unaffected}));
 }finally{
  if(stopped)child.kill('SIGCONT');if(timer)clearInterval(timer);for(const observer of observerTimers)clearTimeout(observer);sender.close();sink.close();
  if(child.exitCode===null){const exited=once(child,'exit');const timer=setTimeout(()=>child.kill('SIGTERM'),1000);if(child.connected)child.send({op:'close'});else child.kill('SIGTERM');await exited;clearTimeout(timer);}
 }
});
