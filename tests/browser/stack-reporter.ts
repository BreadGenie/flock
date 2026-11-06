import {readFileSync} from 'node:fs';
import type {Reporter,FullResult} from '@playwright/test/reporter';
const files=['.dev/server.pid','.dev/demo.pid','.dev/turn.pid',...['control','mariadb','redis'].map(n=>`.dev/control-bench/${n}.pid`)];
function identity(file:string){
 const pid=Number(readFileSync(file,'utf8'));
 if(!Number.isInteger(pid)||pid<=1)throw Error(`Invalid stack PID in ${file}`);
 const stat=readFileSync(`/proc/${pid}/stat`,'utf8');
 const fields=stat.slice(stat.lastIndexOf(')')+2).split(' ');
 if(fields[0]==='Z')throw Error(`Zombie stack process: ${file}`);
 return `${pid}:${fields[19]}`;
}
export default class StackReporter implements Reporter {
 private saved=new Map<string,string>();private failure='';private timer?:ReturnType<typeof setInterval>;
 onBegin(){
  try{for(const file of files)this.saved.set(file,identity(file));}
  catch(error){this.failure=`DEV STACK UNAVAILABLE AT GATE START: ${String(error)}`;console.error(this.failure);}
  this.timer=setInterval(()=>this.check(),250);
 }
 private check(){
  if(this.failure)return;
  try{for(const [file,expected]of this.saved)if(identity(file)!==expected)throw Error(`Stack process replaced: ${file}`);}
  catch(error){this.failure=`DEV STACK DISAPPEARED MID-GATE: ${String(error)}`;console.error(this.failure);}
 }
 onEnd(_result:FullResult){clearInterval(this.timer);this.check();if(this.failure)return {status:'failed' as const};}
}
