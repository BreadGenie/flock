// Never subtract across a reset, tuple change, or unobserved setup interval.
export class PathCounter {
 total=0n;
 private prior?:{path:string,raw:bigint,epoch:number};
 observe(path:string,raw:string,epoch:number) {
  const n=BigInt(raw),p=this.prior; this.prior={path,raw:n,epoch};
  const delta=p && p.epoch===epoch && p.path===path && path==='direct' && n>=p.raw ? n-p.raw : 0n;
  this.total+=delta; return delta;
 }
}
