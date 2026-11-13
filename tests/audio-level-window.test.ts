import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSocket} from 'node:dgram';
import {setTimeout as delay} from 'node:timers/promises';
import * as mediasoup from 'mediasoup';

for(const interval of [100,250])test(`native audio observations honor the ${interval} ms window with 20 ms RTP`,async()=>{
 const worker=await mediasoup.createWorker({logLevel:'error'}),socket=createSocket('udp4');
 try{
  const router=await worker.createRouter({mediaCodecs:[{kind:'audio',mimeType:'audio/opus',clockRate:48000,channels:2}]});
  const transport=await router.createPlainTransport({listenInfo:{protocol:'udp',ip:'127.0.0.1'},rtcpMux:true,comedia:true});
  const producer=await transport.produce({kind:'audio',rtpParameters:{codecs:[{mimeType:'audio/opus',payloadType:111,clockRate:48000,channels:2}],headerExtensions:[{uri:'urn:ietf:params:rtp-hdrext:ssrc-audio-level',id:1}],encodings:[{ssrc:234567}],rtcp:{cname:'level-window'}}});
  const observer=await router.createAudioLevelObserver({maxEntries:1,threshold:-80,interval});await observer.addProducer({producerId:producer.id});
  const reports:number[]=[];observer.on('volumes',rows=>{if(rows.some(r=>r.producer.id===producer.id))reports.push(Date.now());});
  const began=Date.now();
  for(let i=0;i<40;i++){
   const packet=Buffer.alloc(23);packet[0]=0x90;packet[1]=111;packet.writeUInt16BE(i,2);packet.writeUInt32BE(i*960,4);packet.writeUInt32BE(234567,8);packet.writeUInt16BE(0xbede,12);packet.writeUInt16BE(1,14);packet[16]=0x10;packet[17]=0x8a;packet.set([0xf8,0xff,0xfe],20);
   socket.send(packet,transport.tuple.localPort,'127.0.0.1');await delay(Math.max(0,began+(i+1)*20-Date.now()));
  }
  console.log('LEVEL_WINDOW',JSON.stringify({interval,reports:reports.map(at=>at-began)}));
  assert.ok(reports.length>=(interval===100?6:2),`only ${reports.length} observations in 800ms`);
  if(interval===250)assert.ok(reports.length<=4,'large-room cadence must remain unchanged');
 }finally{socket.close();worker.close();}
});
