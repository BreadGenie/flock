import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
export function udpBuffer(name:string):number {
 const raw=process.env[name]??String(8*1024*1024);
 if(!/^\d+$/.test(raw)||!Number.isSafeInteger(Number(raw))||Number(raw)<16384||Number(raw)>1073741824)throw new Error(`${name} must be integer bytes between 16384 and 1073741824`);
 return Number(raw);
}
/** Linux reports doubled SO_*BUF accounting; never infer effective size from a request. */
export async function udpObservation(port:number,requestedReceive:number,requestedSend:number){
 let receive:number|null=null,send:number|null=null,drops:number|null=null;
 try{
  const {stdout}=await exec('ss',['-u','-a','-n','-m',`sport = :${port}`],{timeout:1000,maxBuffer:8192});
  const memory=stdout.match(/skmem:\(([^)]+)\)/)?.[1];
  if(memory){receive=Number(memory.match(/rb(\d+)/)?.[1])||null;send=Number(memory.match(/tb(\d+)/)?.[1])||null;const d=memory.match(/(?:^|,)d(\d+)/);drops=d?Number(d[1]):null;}
 }catch{} // Non-Linux/missing ss is explicitly unavailable.
 return {requestedReceive,requestedSend,receive,send,drops,accounting:'linux_doubled',observedAt:Date.now()};
}
