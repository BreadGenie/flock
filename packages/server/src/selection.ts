/** Room-wide level history; a receiver excludes itself before choosing three slots. */
export class AudioSelection {
  private levels=new Map<string,{db:number;at:number}>();
  private slots=new Map<string,string[]>();
  private challengers=new Map<string,{id:string;since:number}>();
  private observed=false;
  observe(rows:{id:string;db:number}[],now:number){
    this.observed=true;
    for(const r of rows)this.levels.set(r.id,{db:r.db,at:now});
  }
  rank(candidates:string[],now:number){return candidates.filter(id=>!this.observed||now-(this.levels.get(id)?.at??0)<800).sort((a,b)=>(this.levels.get(b)?.db??-127)-(this.levels.get(a)?.db??-127));}
  select(receiver:string,candidates:string[],now:number){
    const ranked=candidates.filter(id=>!this.observed || now-(this.levels.get(id)?.at??0)<800).sort((a,b)=>(this.levels.get(b)?.db??-127)-(this.levels.get(a)?.db??-127));
    const selected=(this.slots.get(receiver)??[]).filter(id=>ranked.includes(id));
    for(const id of ranked)if(selected.length<3&&!selected.includes(id))selected.push(id);
    const challenger=ranked.find(id=>!selected.includes(id));
    const weakest=[...selected].sort((a,b)=>(this.levels.get(a)?.db??-127)-(this.levels.get(b)?.db??-127))[0];
    if(challenger&&weakest&&(this.levels.get(challenger)?.db??-127)>=(this.levels.get(weakest)?.db??-127)+6){
      const old=this.challengers.get(receiver);
      if(old?.id!==challenger)this.challengers.set(receiver,{id:challenger,since:now});
      else if(now-old.since>=300){selected[selected.indexOf(weakest)]=challenger;this.challengers.delete(receiver);}
    }else this.challengers.delete(receiver);
    this.slots.set(receiver,selected);return selected;
  }
  forget(receiver:string){this.slots.delete(receiver);this.challengers.delete(receiver);}
  remove(id:string){this.levels.delete(id);}
}
