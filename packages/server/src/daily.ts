import {randomUUID} from 'node:crypto';
import {AuthError,type Grant} from './auth.js';
/** Session-only control state shared by every execution shard in a Room. */
export class Daily {
 private messages:{id:string;connection:string;subject:string;time:number;text:string}[]=[];
 private rates=new Map<string,number[]>();
 private hands=new Map<string,{subject:string;endpoint:string;connection:string;time:number;order:number}>();
 private order=0;
 snapshot(){return {messages:[...this.messages],hands:[...this.hands.values()].sort((a,b)=>a.order-b.order)};}
 private limit(g:Grant,kind:string,count:number,window:number){
  for(const [key,times] of this.rates)if(!times.some(t=>Date.now()-t<10000))this.rates.delete(key);
  const key=JSON.stringify([g.subject,g.endpoint,kind]),now=Date.now();
  const times=(this.rates.get(key)??[]).filter(t=>now-t<window);
  if(times.length>=count)throw new AuthError('rate_limited',`Maximum ${count} ${kind} events per ${window/1000} seconds`);
  times.push(now);this.rates.set(key,times);
 }
 private key(g:Grant){return JSON.stringify([g.subject,g.endpoint]);}
 attach(g:Grant){const hand=this.hands.get(this.key(g));if(hand)hand.connection=g.connection;}
 forget(g:Grant){return this.hands.delete(this.key(g));}
 hand(g:Grant,b:any){
  if(typeof b.raised!=='boolean')throw new AuthError('invalid_hand','Specify raised');
  let key=this.key(g);
  if(b.connection && b.connection!==g.connection){
   if(b.raised || !g.actions.includes('moderate_hands'))throw new AuthError('action_denied','Only hosts can lower another hand');
   const entry=[...this.hands.entries()].find(([,h])=>h.connection===b.connection);if(entry)key=entry[0];else return this.snapshot().hands;
  }
  this.limit(g,'hand',10,10000);
  if(b.raised){if(!this.hands.has(key))this.hands.set(key,{subject:g.subject,endpoint:g.endpoint,connection:g.connection,time:Date.now(),order:++this.order});}
  else this.hands.delete(key);
  return this.snapshot().hands;
 }
 reaction(g:Grant,b:any){
  if(!['👍','👏','❤️','😂','🎉'].includes(b.emoji))throw new AuthError('invalid_reaction','Choose a supported reaction');
  this.limit(g,'reaction',3,5000);
  return {connection:g.connection,subject:g.subject,emoji:b.emoji,time:Date.now(),expiresAt:Date.now()+3000};
 }
 chat(g:Grant,b:any){
  if(Object.keys(b).some(k=>k!=='text')||typeof b.text!=='string'||!b.text.trim())throw new AuthError('invalid_message','Send nonempty text only');
  if(Buffer.byteLength(b.text,'utf8')>4096)throw new AuthError('message_too_large','Maximum chat size is 4096 UTF-8 bytes');
  this.limit(g,'chat',5,10000);
  const message={id:randomUUID(),connection:g.connection,subject:g.subject,time:Date.now(),text:b.text};
  this.messages.push(message);if(this.messages.length>100)this.messages.shift();return message;
 }
}
