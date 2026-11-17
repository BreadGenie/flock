import {randomUUID} from 'node:crypto';
import type {Spool} from './spool.js';

type Binding={project:string;connection:string;execution_generation:string;jti:string;exp:number};
type Observation=Binding&{
 source_id:string;boot_id:string;leg_type:'caption';cumulative:string;window_start:string;window_end:string;
};

/** Monotone PCM sample counts, partitioned by attempt and UTC month. Pending
 * observations are bounded even during persistent spool failure. */
export class ProcessingMeter {
 private rows=new Map<string,{observation?:Observation;total:bigint;closed:boolean;dirty:boolean}>();
 constructor(private spool:Pick<Spool,'observeMany'|'finish'>,private boot:string,private limit=128){}

 open(binding:()=>Binding,producerId:string){
  if(this.rows.size>=this.limit)return;
  const id='caption-'+producerId+'-'+randomUUID();
  let source:string|undefined,closed=false;
  const prepare=()=>{
   const b=binding(),now=Date.now();
   if(closed||now>=b.exp*1000)return;
   const end=new Date(now).toISOString().replace('T',' ').slice(0,-1);
   const next=id+'-'+end.slice(0,7);
   if(next!==source){
    this.finish(source);source=undefined;
    if(this.rows.size>=this.limit)return;
    source=next;this.rows.set(source,{total:0n,closed:false,dirty:false});
   }
   return {b,end,source,row:this.rows.get(source)!};
  };
  let pending:ReturnType<typeof prepare>;
  return {
   ready:()=>!!(pending=prepare()),
   samples:(count:number)=>{
    if(!pending)return;
    const {b,end,source,row}=pending;
    pending=undefined;
    row.total+=BigInt(count);
    row.observation={...b,source_id:source,boot_id:this.boot,leg_type:'caption',cumulative:String(row.total),window_start:row.observation?.window_start??end,window_end:end};
    row.dirty=true;
   },
   close:()=>{closed=true;pending=undefined;this.finish(source);},
  };
 }

 private finish(source:string|undefined){
  const current=source&&this.rows.get(source);
  if(current)current.closed=true;
 }

 checkpoint(force=false){
  const pending=[...this.rows].filter(([,row])=>row.dirty);
  if(pending.length)this.spool.observeMany(pending.map(([,row])=>row.observation!),force);
  for(const [,row] of pending)row.dirty=false;
  for(const [id,row] of this.rows)if(row.closed||force){
   this.spool.finish(id);this.rows.delete(id);
  }
 }
}
