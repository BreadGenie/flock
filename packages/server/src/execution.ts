import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {AuthError} from './auth.js';
import {availableParallelism} from 'node:os';
import {randomUUID} from 'node:crypto';
import * as mediasoup from 'mediasoup';
import {bootMs,createAuthorityWorker} from './authority/native.js';
import {AuthoritySupervisor} from './authority/supervisor.js';
import {udpGrantPolicy,udpObservation,verifyUdpGrant} from './udp.js';
type Store={call<T=any>(method:string,body:unknown):Promise<T>};
export type ExecutionShard={id:string;generation:string;project:string;session:string;worker:mediasoup.types.Worker;rtc:mediasoup.types.WebRtcServer;router:mediasoup.types.Router;observer:mediasoup.types.AudioLevelObserver;lease:number;index:number;participants:number};
export function workerPortPlan(base:number,count:number,production=true){
 if(!Number.isSafeInteger(count)||count<1||count>32)throw Error('Worker count must be an integer from 1 to 32');
 const ports=Array.from({length:count},(_,i)=>base+i);
 if(!Number.isSafeInteger(base)||ports.some(p=>p<1024||p>65535 ||
   (p>=50200&&p<=50478)||(p>=26000&&p<=29008)||(production&&p>=50090&&p<=50199)))
  throw Error('Worker port plan overlaps a reserved range or is invalid');
 return ports;
}
const codecs:NonNullable<mediasoup.types.RouterOptions['mediaCodecs']>=[{kind:'audio',mimeType:'audio/opus',clockRate:48000,channels:2},{kind:'video',mimeType:'video/VP8',clockRate:90000,parameters:{'x-google-start-bitrate':1000}}];
type PoolOptions={base:number;count?:number;roomWorkerParticipantLimit?:number;fixture?:boolean;tcp?:boolean;receive:number;send:number;nativeLeaseMs?:number;onFailure?:(shards:ExecutionShard[])=>Promise<void>;onAuthorityFailure?:()=>void};

/** Owns reservation load, native allocations and durable execution generations.
 * A reservation is released once on failure or participant departure. Router and
 * lease details stay at this internal gateway seam, never in client requests. */
export class ExecutionPool{
 private slots:{worker:mediasoup.types.Worker;rtc:mediasoup.types.WebRtcServer;load:number;port:number;dead:boolean;started:string;udpStartup:Awaited<ReturnType<typeof verifyUdpGrant>>}[]=[];
 private cohort=randomUUID();
 private roomLoads=new Map<string,Map<number,number>>();
 private inventory=new Set<ExecutionShard>();
 private cpu=new Map<number,{at:number;total:number}>();
 private closing=false;
 private supervisor?:AuthoritySupervisor;
 private failures=new Set<Promise<void>>();
 private stopped=new Set<string>();
 private shards=new Map<string,Promise<ExecutionShard>>();
 private constructor(private store:Store,private options:PoolOptions & {udpPolicy:ReturnType<typeof udpGrantPolicy>}){}
 static async create(store:Store,options:PoolOptions){
  const limit=options.roomWorkerParticipantLimit??200;
  if(!Number.isSafeInteger(limit)||limit<1)throw Error('Room Worker participant limit must be a positive safe integer');
  const udpPolicy=udpGrantPolicy(options.receive,options.send);
  const pool=new ExecutionPool(store,{...options,roomWorkerParticipantLimit:limit,udpPolicy});
  const count=options.count??Math.max(1,availableParallelism()-1);
  const ports=workerPortPlan(options.base,count,!options.fixture);
  const health=await store.call<any>('health',{});
  if(!health.execution_protocols?.includes(2)||!health.execution_cohorts)throw Error('Control must support execution protocol 2 before Worker placement');
  try{
   pool.supervisor=await AuthoritySupervisor.start(options.onAuthorityFailure);
   for(const port of ports)pool.slots.push(await pool.spawn(port,pool.slots.length));
   return pool;
  }catch(error){await pool.close();throw error;}
 }
 private async spawn(port:number,index:number){
  const worker=await createAuthorityWorker({rtcMinPort:Number(process.env.RTC_MIN_PORT??51000),rtcMaxPort:Number(process.env.RTC_MAX_PORT??51999),logLevel:'warn'},this.supervisor);
  try{
   const started=readFileSync(`/proc/${worker.pid}/stat`,'utf8').split(') ')[1].split(' ')[19];
   const rtc=await worker.createWebRtcServer({listenInfos:[...(this.options.tcp?[{protocol:'tcp' as const,ip:'127.0.0.1',port}]:[]),{protocol:'udp',ip:process.env.RTC_LISTEN_IP??'127.0.0.1',announcedAddress:process.env.RTC_ANNOUNCED_IP??'127.0.0.1',port,recvBufferSize:this.options.receive,sendBufferSize:this.options.send}]});
   const udpStartup=await verifyUdpGrant(port,worker.pid,this.options.receive,this.options.send,this.options.udpPolicy);
   if(worker.closed)throw Error('Worker closed before UDP listener qualification');
   const slot={worker,rtc,port,load:0,dead:false,started,udpStartup};
   worker.on('died',()=>{
    slot.dead=true;
    const flight=this.recover(index,slot).catch(error=>console.error('Worker replacement unavailable',index,String(error)));
    this.failures.add(flight);void flight.finally(()=>this.failures.delete(flight));
   });
   return slot;
  }catch(error){if(!worker.subprocessClosed){const done=once(worker,'subprocessclose');worker.close();await done;}throw error;}
 }
 private async recover(index:number,slot:ExecutionPool['slots'][number]){
  // The native exit is an independent stop proof. An error notification alone
  // cannot authorize retirement: verify the owned PID/start-time is gone or a
  // zombie first, killing only that exact child if it is unexpectedly still live.
  for(let attempt=0;;attempt++){
   let stat:string|undefined;
   try{stat=readFileSync(`/proc/${slot.worker.pid}/stat`,'utf8').split(') ')[1];}catch(error:any){if(error.code!=='ENOENT')throw error;}
   if(!stat||stat.split(' ')[19]!==slot.started||stat.startsWith('Z'))break;
   if(attempt===0)process.kill(slot.worker.pid,'SIGKILL');
   if(attempt>100)throw Error('Native Worker stop proof unavailable');
   await new Promise(r=>setTimeout(r,10));
  }
  const affected:ExecutionShard[]=[];
  for(const [key,pending]of [...this.shards]){
   const shard=await pending.catch(()=>undefined);
   if(shard?.worker===slot.worker){this.stopped.add(shard.generation);this.inventory.delete(shard);this.shards.delete(key);affected.push(shard);}
  }
  for(const shard of affected){
   let delay=250;
   while(this.authorityAvailable){
    try{
     await this.store.call('retire',{project:shard.project,session:shard.session,generation:shard.generation});
     break;
    }catch(error){
     // Retirement is idempotent after stop proof. A lost reply must not
     // permanently disable the slot or let a new generation bypass fencing.
     if(!(error instanceof TypeError)&&!(error instanceof DOMException&&['TimeoutError','AbortError'].includes(error.name))
       &&!(error instanceof AuthError&&error.code==='control_unavailable'))throw error;
     await new Promise(resolve=>setTimeout(resolve,delay));
     delay=Math.min(delay*2,1000);
    }
   }
  }
  await this.options.onFailure?.(affected);
  if(!this.authorityAvailable)return;
  const replacement=await this.spawn(slot.port,index);
  if(!this.authorityAvailable){replacement.worker.close();return;}
  this.slots[index]=replacement;
 }
 get authorityAvailable(){return !this.closing&&this.supervisor?.available===true;}
 assertAuthority(){if(!this.authorityAvailable)throw new AuthError('replacement_unavailable','Media authority supervisor unavailable');}
 async reserve(project:string,session:string){
  this.assertAuthority();
  const healthy=this.slots.map((s,index)=>({s,index})).filter(({s})=>!s.dead&&!s.worker.closed);
  if(!healthy.length)throw new AuthError('replacement_unavailable','No healthy execution Worker');
  const candidates=healthy.filter(({s})=>s.load<this.options.roomWorkerParticipantLimit!);
  if(!candidates.length){
   if(healthy.length<this.slots.length)throw new AuthError('replacement_unavailable','Execution Worker replacement pending');
   throw new AuthError('room_full','All execution Workers are at participant capacity');
  }
  const roomKey=JSON.stringify([project,session]);
  let loads=this.roomLoads.get(roomKey);
  if(!loads){loads=new Map();this.roomLoads.set(roomKey,loads);}
  const least=candidates.reduce((best,current)=>current.s.load<best.s.load?current:best);
  const eligibleHomes=candidates.filter(({index})=>(loads!.get(index)??0)>0);
  const home=eligibleHomes.reduce<typeof eligibleHomes[number]|undefined>((best,current)=>!best||(loads!.get(current.index)??0)>(loads!.get(best.index)??0)?current:best,undefined);
  // Include pending reservations and fill an existing eligible home before
  // opening another Router. Balance spillover by eligible Worker load.
  const index=home?.index??least.index;
  loads.set(index,(loads.get(index)??0)+1);
  const slot=this.slots[index];slot.load++;
  let released=false;
  const release=()=>{if(!released){released=true;slot.load--;const remaining=loads!.get(index)!-1;if(remaining)loads!.set(index,remaining);else loads!.delete(index);if(!loads!.size)this.roomLoads.delete(roomKey);}};
  const key=JSON.stringify([project,session,index]);
  let pending=this.shards.get(key);
  if(!pending){
   pending=(async()=>{
    const router=await slot.worker.createRouter({mediaCodecs:codecs});
    try{
     const observer=await router.createAudioLevelObserver({maxEntries:1004,threshold:-80,interval:250});
     const shard:ExecutionShard={id:String(index),generation:randomUUID(),project,session,worker:slot.worker,rtc:slot.rtc,router,observer,lease:0,index,participants:0};
     await this.renew(shard);this.inventory.add(shard);return shard;
    }catch(error){router.close();throw error;}
   })();this.shards.set(key,pending);
   void pending.catch(()=>{if(this.shards.get(key)===pending)this.shards.delete(key);});
  }
  try{const shard=await pending;this.assertAuthority();shard.participants++;return {shard,release:()=>{if(!released){shard.participants--;release();}}};}catch(error){release();throw error;}
 }
 async renew(shard:ExecutionShard){
  this.assertAuthority();
  const before=bootMs();
  if(shard.lease&&before>=shard.lease)throw new AuthError('lease_expired','Execution lease expired');
  await this.store.call('lease',{project:shard.project,session:shard.session,generation:shard.generation,node_id:'local',worker_id:String(shard.worker.pid),shard_id:shard.id,cohort_id:this.cohort,execution_protocol:2});
  this.assertAuthority();
  if(shard.lease&&bootMs()>=shard.lease)throw new AuthError('lease_expired','Execution lease expired');
  shard.lease=before+(this.options.nativeLeaseMs??60000)-100;
 }
 async retire(shard:ExecutionShard){
  const key=JSON.stringify([shard.project,shard.session,shard.index]);
  shard.router.close();this.inventory.delete(shard);this.shards.delete(key);
  if(!shard.worker.closed)await shard.worker.dump();
  else if(!this.stopped.has(shard.generation))throw Error('Native stop proof unavailable');
  await this.store.call('retire',{project:shard.project,session:shard.session,generation:shard.generation});
 }
 activeShards(){return [...this.inventory];}
 async udp(index=0){
  const slot=this.slots[index];
  return {...await udpObservation(slot.port,this.options.receive,this.options.send),startup:slot.udpStartup};
 }
 async snapshot(){return Promise.all(this.slots.map(async(s,index)=>{
  const udp=await this.udp(index);
  const base={observedAt:Date.now(),index,pid:s.worker.pid,port:s.port,participants:s.load,available:!s.dead&&!s.worker.closed,udp};
  try{
   const [usage,dumps]=await Promise.all([s.worker.getResourceUsage(),Promise.all([...this.inventory].filter(shard=>shard.worker===s.worker&&!shard.router.closed).map(shard=>shard.router.dump()))]);
   const at=performance.now(),total=usage.ru_utime+usage.ru_stime,previous=this.cpu.get(s.worker.pid);this.cpu.set(s.worker.pid,{at,total});
   return {...base,cpu:{percent:previous&&at>previous.at?100*(total-previous.total)/(at-previous.at):null,userMs:usage.ru_utime,systemMs:usage.ru_stime},maxRssKiB:usage.ru_maxrss,transports:dumps.reduce((n,d)=>n+d.transportIds.length,0),consumers:dumps.reduce((n,d)=>n+d.mapConsumerIdProducerId.length,0),producers:dumps.reduce((n,d)=>n+d.mapProducerIdConsumerIds.length,0)};
  }catch{return {...base,cpu:{percent:null,userMs:null,systemMs:null},maxRssKiB:null,transports:null,consumers:null,producers:null};}
 }));}
 async barrier(){await Promise.all(this.slots.filter(s=>!s.dead&&!s.worker.closed).map(s=>s.worker.dump()));}
 async close(){this.closing=true;await Promise.all(this.failures);await Promise.all(this.slots.map(async s=>{if(s.worker.subprocessClosed)return;const done=once(s.worker,'subprocessclose');s.worker.close();await done;}));await this.supervisor?.close();}
}
