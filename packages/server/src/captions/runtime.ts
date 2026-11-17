import type {types} from 'mediasoup';
import {AudioTap} from './audio-tap.js';
import {CaptionProcessor,type CaptionStatus,type SpeechHints} from './processor.js';
import {SpeechGate} from './speech-gate.js';
import type {CaptionEvents} from './room.js';

type Options={
 router:types.Router;
 producer:types.Producer;
 server:{url:string;key:string};
 hints:()=>SpeechHints;
 authorized:()=>boolean;
 events:CaptionEvents;
 canMeter:()=>boolean;
 onSamples:(samples:number)=>void;
 onClose:()=>void;
};

/** Owns one bounded processing attempt. Cancellation fences PCM before releasing native resources. */
export function processCaption(options:Options){
 const abort=new AbortController();
 let gate:SpeechGate|undefined, unsubscribe:(()=>void)|undefined, idle:NodeJS.Timeout|undefined;
 function stop(){
  if(abort.signal.aborted)return;
  abort.abort();unsubscribe?.();clearInterval(idle);
  processor.close();gate?.close();options.onClose();
 }
 function fail(status:CaptionStatus){options.events.status(status);stop();}
 const processor=new CaptionProcessor({
  ...options.server,hints:options.hints,onSamples:options.onSamples,onTranscript:options.events.text,
  onStatus:status=>status==='ready'||status==='connecting'?options.events.status(status):fail(status),
 });
 const done=(async()=>{
  let tap:AudioTap|undefined;
  try{
   tap=await AudioTap.open(options.router,options.producer,()=>fail('unavailable'),abort.signal);
   if(abort.signal.aborted)return;
   const {SileroSpeechDetector}=await import('./speech-detector.js');
   const detector=await SileroSpeechDetector.create();
   if(abort.signal.aborted)return;
   await processor.connect();
   if(abort.signal.aborted)return;
   gate=new SpeechGate(detector,pcm=>{
    if(!options.authorized())return false;
    if(!options.canMeter()){fail('overloaded');return false;}
    return processor.append(pcm);
   },()=>processor.commit());
   unsubscribe=tap.subscribe(frame=>options.authorized()?gate!.write(frame.pcm):undefined,()=>fail('overloaded'));
   idle=setInterval(()=>gate?.idle(),200).unref();
   await tap.done;
  }catch{if(!abort.signal.aborted)fail('unavailable');}
  finally{stop();await tap?.close();}
 })();
 return {stop,done};
}

export function captionHints(title:string,names:Iterable<string>):SpeechHints{
 const clean=new Map<string,string>();
 for(const value of names){
  const name=value.normalize('NFKC').trim();
  if(name&&name.length<=80&&!/[\p{C}]/u.test(name)&&!name.includes('<|')&&!name.includes('|>')){
   const key=name.toLocaleLowerCase('en-US');
   if(!clean.has(key))clean.set(key,name);
  }
  if(clean.size===20)break;
 }
 return {title, names:[...clean.values()],vocabulary_version:'frappe-v1'};
}
