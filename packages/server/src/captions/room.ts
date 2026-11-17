import {randomUUID} from 'node:crypto';
import {AuthError} from '../auth.js';
import type {CaptionStatus,CaptionText} from './processor.js';

type Speaker={connection:string;subject:string;displayName:string};
export type CaptionSource={id:string;speaker:()=>Speaker|undefined};
export type CaptionEvent=
 | {type:'subscription';enabled:boolean}
 | {type:'status';producerId:string;status:CaptionStatus}
 | {type:'text';caption:CaptionText&Speaker&{producerId:string}};
export type CaptionEvents={text:(value:CaptionText)=>void;status:(value:CaptionStatus)=>void};
type Attempt={stop:()=>void;status:CaptionStatus;retryAt:number};
type Options<S>={
 encrypted?:boolean;
 available?:boolean;
 sources:()=>Iterable<S>;
 authorized:(connection:string)=>boolean;
 deliver:(connection:string,event:CaptionEvent)=>void;
 process:(source:S,events:CaptionEvents)=>()=>void;
};

/** All callbacks are fenced to the current attempt and current room authority. */
export class CaptionRoom<S extends CaptionSource> {
 private subscribers=new Set<string>();
 private attempts=new Map<string,Attempt>();
 private timer?:NodeJS.Timeout;
 private closed=false;

 constructor(private options:Options<S>){}

 toggle(connection:string,enabled:boolean){
  if(this.closed||!this.options.authorized(connection))throw new AuthError('action_denied','use_captions');
  if(enabled&&this.options.encrypted)throw new AuthError('captions_encrypted','Captions are unavailable in encrypted sessions');
  if(enabled&&this.options.available===false)throw new AuthError('captions_unavailable','Caption processing is unavailable');
  if(enabled){
   this.subscribers.add(connection);
   this.options.deliver(connection,{type:'subscription',enabled:true});
   for(const [producerId,attempt] of this.attempts)this.options.deliver(connection,{type:'status',producerId,status:attempt.status});
   this.timer??=setInterval(()=>this.reconcile(),500).unref();
  }else this.remove(connection);
  this.reconcile();
  return {enabled};
 }

 remove(connection:string,notify=true){
  if(this.subscribers.delete(connection)&&notify)this.options.deliver(connection,{type:'subscription',enabled:false});
  if(!this.subscribers.size){
   clearInterval(this.timer);this.timer=undefined;
   for(const id of this.attempts.keys())this.stop(id);
  }
 }

 authorityChanged(connection:string){
  if(!this.options.authorized(connection))this.remove(connection);
 }

 hasAuthorizedSubscribers(){
  for(const id of this.subscribers)if(this.options.authorized(id))return true;
  return false;
 }

 reconcile(){
  for(const connection of this.subscribers)this.authorityChanged(connection);
  if(!this.subscribers.size)return;
  const desired=new Map<string,S>();
  for(const source of this.options.sources())if(source.speaker())desired.set(source.id,source);
  for(const id of this.attempts.keys())if(!desired.has(id))this.stop(id,true);
  for(const [id,source] of desired){
   if(!this.subscribers.size)break;
   const previous=this.attempts.get(id);
   if(previous&&(previous.retryAt===0||previous.retryAt>Date.now()))continue;
   this.stop(id);
   this.start(source);
  }
 }

 private start(source:S){
  const {id}=source, prefix=randomUUID();
  const attempt:Attempt={status:'connecting',retryAt:0,stop:()=>{}};
  this.attempts.set(id,attempt);
  const status=(value:CaptionStatus)=>{
   if(this.attempts.get(id)!==attempt)return;
   if(value!=='ready'&&value!=='connecting')attempt.retryAt=Date.now()+(value==='expired'?0:3000+Math.random()*2000);
   attempt.status=value;
   this.broadcast({type:'status',producerId:id,status:value});
  };
  status('connecting');
  if(this.attempts.get(id)!==attempt)return;
  try{
   attempt.stop=this.options.process(source,{
    status,
    text:value=>{
     if(this.attempts.get(id)!==attempt||attempt.retryAt)return;
     const speaker=source.speaker();
     if(speaker)this.broadcast({type:'text',caption:{...value,...speaker,id:prefix+':'+value.id,producerId:id}});
    },
   });
  }catch{status('unavailable');}
 }

 private broadcast(event:CaptionEvent){
  for(const connection of this.subscribers){
   this.authorityChanged(connection);
   if(this.subscribers.has(connection))this.options.deliver(connection,event);
  }
 }

 private stop(id:string,notify=false){
  const attempt=this.attempts.get(id);
  if(!attempt)return;
  this.attempts.delete(id);
  attempt.stop();
  if(notify)this.broadcast({type:'status',producerId:id,status:'closed'});
 }

 close(){
  this.closed=true;
  for(const connection of this.subscribers)this.remove(connection,false);
 }
}
