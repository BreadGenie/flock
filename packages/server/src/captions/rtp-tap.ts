import type {types} from 'mediasoup';
import {MAX_PACKET_BYTES,MAX_TRACKS} from '@jetbridge/processing-protocol';

export class RtpTap {
 private static active={live:0,capture:0};
 private transport?:types.DirectTransport;
 private consumer?:types.Consumer;
 private stopped=false;
 private opening=true;
 private finish!:()=>void;
 readonly done=new Promise<void>(resolve=>{this.finish=resolve;});

 private constructor(private pool:'live'|'capture'){}
 static async open(router:types.Router,producer:types.Producer,packet:(rtp:Buffer)=>void,signal?:AbortSignal,pool:'live'|'capture'='live'){
  if(producer.kind!=='audio')throw Error('Processing requires audio');
  if(RtpTap.active[pool]>=MAX_TRACKS)throw Error('Audio tap capacity reached');
  const tap=new RtpTap(pool);
  RtpTap.active[pool]++;
  const stop=()=>tap.close();
  producer.observer.once('close',stop);
  signal?.addEventListener('abort',stop,{once:true});
  void tap.done.then(()=>{
   producer.observer.off('close',stop);
   signal?.removeEventListener('abort',stop);
  });
  const cancelled=()=>tap.stopped||producer.closed||signal?.aborted;
  try{
   if(cancelled())throw Error('Audio tap cancelled');
   const transport=await router.createDirectTransport({maxSendMessageSize:MAX_PACKET_BYTES,maxReceiveMessageSize:MAX_PACKET_BYTES});
   if(cancelled()){transport.close();throw Error('Audio tap cancelled');}
   tap.transport=transport;
   const consumer=await transport.consume({
    producerId:producer.id,paused:true,
    rtpCapabilities:{codecs:[{kind:'audio',mimeType:'audio/opus',preferredPayloadType:111,clockRate:48000,channels:2,parameters:{},rtcpFeedback:[]}]},
   });
   if(cancelled())throw Error('Audio tap cancelled');
   tap.consumer=consumer;
   consumer.once('producerclose',stop);
   consumer.on('rtp',rtp=>{
    if(!tap.stopped&&rtp.length>=12&&rtp.length<=MAX_PACKET_BYTES)packet(rtp);
   });
   return tap;
  }catch(error){tap.close();throw error;}
  finally{
   tap.opening=false;
   if(tap.stopped)tap.release();
  }
 }

 get payloadType(){return this.consumer!.rtpParameters.codecs[0].payloadType;}
 async resume(){await this.consumer?.resume();}
 close(){
  if(this.stopped)return;
  this.stopped=true;
  this.transport?.close();
  if(!this.opening)this.release();
 }
 private release(){
  RtpTap.active[this.pool]--;
  this.finish();
 }
}
