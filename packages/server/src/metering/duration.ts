/** Monotonic union of chronological native intervals for one connection. */
export class ConnectionDuration {
 total=0n;
 private end=0;
 observe(start:number,end:number){
  start=Math.max(start,this.end);
  if(end<=start)return;
  this.total+=BigInt(end-start);this.end=end;
  return {start,end,cumulative:this.total.toString()};
 }
}
