import { randomUUID } from 'node:crypto';
/** Monotonic union of chronological native intervals for one connection. */
export class ConnectionDuration {
 total=0n;
 private generation=randomUUID();
 get boot(){return this.generation;}
 // A resumed span keeps its counter but cannot reuse a terminal identity.
 rotateGeneration(){this.generation=randomUUID();}
 private end=0;
 observe(start:number,end:number){
  start=Math.max(start,this.end);
  if(end<=start)return;
  this.total+=BigInt(end-start);this.end=end;
  return {start,end,cumulative:this.total.toString()};
 }
}
