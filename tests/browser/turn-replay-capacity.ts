import {readFileSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);

/** Abrupt browser teardown can leave UDP allocations until their REST expiry.
 * A rapid isolated replay creates 24 allocations per case on this host. Wait
 * outside the test's clock instead of changing quotas or media assertions. */
export async function waitForTurnReplayCapacity(maximum?:number){
 const config=readFileSync('.dev/turnserver.conf','utf8');
 const number=(key:string)=>{const match=new RegExp(`^${key}=(\\d+)$`,'m').exec(config);if(!match)throw Error('TURN replay capacity configuration unavailable');return Number(match[1]);};
 const low=number('min-port'),high=number('max-port'),quota=number('total-quota');
 const pid=Number(readFileSync('.dev/turn.pid','utf8'));
 if(!Number.isSafeInteger(pid)||pid<=1)throw Error('Owned TURN PID unavailable');
 const limit=Math.min(maximum??quota,Math.floor(quota*2/3)),started=Date.now();let logged=0;
 if(!Number.isSafeInteger(limit)||limit<0)throw Error('Invalid TURN replay capacity limit');
 for(;;){
  const {stdout}=await exec('ss',['-u','-a','-n','-p']);const ports=new Set<number>();
  for(const line of stdout.split('\n'))if(line.includes(`pid=${pid},`))for(const value of line.matchAll(/:(\d+)\b/g)){
   const port=Number(value[1]);if(low<=port&&port<=high)ports.add(port);
  }
  const now=Date.now();
  if(ports.size<=limit || now-logged>=30000){console.log('TURN_REPLAY_HEADROOM',JSON.stringify({activeRelayPorts:ports.size,quota,limit,elapsedSeconds:Math.round((now-started)/1000)}));logged=now;}
  if(ports.size<=limit)return;
  if(now-started>350000)throw Error('Owned TURN allocation capacity did not drain');
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
}
