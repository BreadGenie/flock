import {server as proxy} from './batch-9-proxy.mjs';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
const base='http://127.0.0.1:17898',direct='http://103.48.90.155:7898',total=Number(process.env.TOTAL??250),publishers=Number(process.env.PUBLISHERS??49),room=await(await fetch(direct+'/room')).text();
const input=JSON.parse(readFileSync('.dev/scale-batch-9/inputs.json','utf8'));let pub,receivers,browser;const spots=[];let stats=[],qualityErrors=[],recording=false;const runAt=Date.now();let readyResolve,readyReject;
const ready=new Promise((resolve,reject)=>{readyResolve=resolve;readyReject=reject});
try{
 console.log('NATIVE_ROW',JSON.stringify({total,publishers,room,input,at:Date.now()}));
 pub=spawn('.dev/scale-batch-6/publishers',['-url',direct,'-room',room,'-n',String(publishers),'-hold','30m',...Object.entries(input).flatMap(([k,v])=>['-'+k,v])],{stdio:['pipe','pipe','inherit'],env:{...process.env,GOGC:'50',GOMEMLIMIT:'1GiB'}});
 const pubReader=(async()=>{for await(const l of createInterface({input:pub.stdout})){console.log(l);try{const x=JSON.parse(l);if(x.publishersReady)readyResolve(x);if(x.nativePublisherStats)stats=x.nativePublisherStats;}catch{}}})();
 let pubDead=null,count=0,errors=0;
 // A premature publisher exit invalidates the run, but killing receivers
 // also destroys their hold evidence: abort only while receivers are still
 // joining; afterwards just record the fault.
 // A premature publisher exit invalidates the run but receivers still finish their
 // hold so their path evidence is preserved; the result records the fault.
 pub.once('exit',code=>{if(code!==0&&code!==null){pubDead=Error('Native publishers exited '+code);console.log('NATIVE_ROW_ERROR',String(pubDead));}readyReject(pubDead??Error('Native publishers exited '+code));});await ready;
 browser=await chromium.launch({headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 for(let i=0;i<2;i++){const p=await browser.newPage();spots.push(p);p.on('console',m=>{if(m.text().startsWith('SPOT_'))console.log(m.text())});p.on('pageerror',e=>console.log('SPOT_PAGE_ERROR',String(e)));await p.goto(base);await p.waitForFunction(()=>typeof window.startSpot==='function');console.log('SPOT_JOIN',JSON.stringify(await p.evaluate(({room,i})=>window.startSpot({room,subject:i===0?'native-sample':'native-recorder'}),{room,i})));}
 const n=total-publishers-spots.length;let quality;
 async function sample(){console.log('SPOT_SAMPLE',JSON.stringify(await Promise.all(spots.map(p=>p.evaluate(()=>window.spot.sample())))));}
 async function observe(){
  try{console.log('RECORDER_START',JSON.stringify(await spots[1].evaluate(()=>window.spot.record())));recording=true}catch(e){qualityErrors.push(String(e));console.log('RECORDER_ERROR',String(e))}

  for(let i=0;i<Number(process.env.SAMPLE_COUNT??4);i++){await sample();await new Promise(r=>setTimeout(r,2000));}
  // Dynamic policy checks are separately labelled: the current Go receive rig has fixed initial audio Consumers.
  if(process.env.SWITCH==='1'&&publishers>=8){
   for(let i=0;i<3;i++){
    const next=i%2===0?3:0,old=i%2===0?0:3,target=stats.find(s=>s.publisher===next&&s.kind==='audio')?.id;
    const before=await Promise.all(spots.map(p=>p.evaluate(()=>window.spot.sample())));
 const began=Date.now();pub.stdin.write(JSON.stringify({speaker:old,active:false})+'\n');pub.stdin.write(JSON.stringify({speaker:next,active:true})+'\n');
    const results=await Promise.all(spots.map(async(p,index)=>{for(;;){const sample=await p.evaluate(()=>window.spot.sample());if(sample.inbound.some(s=>s.producerId===target&&s.packetsReceived>(before[index].inbound.find(v=>v.producerId===target)?.packetsReceived??0)&&s.totalAudioEnergy>(before[index].inbound.find(v=>v.producerId===target)?.totalAudioEnergy??0)))return {index,target,ms:Date.now()-began};if(Date.now()-began>3000)return {index,target,ms:null,timeoutMs:Date.now()-began};await new Promise(r=>setTimeout(r,25));}}));
    console.log('SPEAKER_SWITCH',JSON.stringify({at:began,next,old,results}));await new Promise(r=>setTimeout(r,1500));
   }
  }
 }
 receivers=spawn('.dev/scale-batch-2/receivers',['-url',direct,'-room',room,'-n',String(n),'-burst',process.env.BURST??'5','-hold',process.env.HOLD??'30s','-camera-layer','0',...(process.env.STAGE_FOLLOW==='0'?['-visible-offset','7']:['-stage-follow']),'-pin-extra'],{stdio:['ignore','pipe','inherit'],env:{...process.env,GOGC:'25',GOMEMLIMIT:'16GiB'}});
 const result=new Promise(r=>receivers.once('exit',r));
 for await(const l of createInterface({input:receivers.stdout})){console.log(l);try{const x=JSON.parse(l);if(x.timings)count++;if(x.error)errors++;if(count+errors===n&&!quality)quality=observe().catch(e=>{qualityErrors.push(String(e));console.log("SPOT_OBSERVATION_ERROR",String(e));});}catch{}}
 const code=await result;if(!quality)quality=observe().catch(e=>{qualityErrors.push(String(e));console.log("SPOT_OBSERVATION_ERROR",String(e));});await quality;
 if(recording){try{const rec=await spots[1].evaluate(()=>window.spot.stopRecording());if(rec){const data=Buffer.from(rec.data.split(',')[1],'base64');delete rec.data;const path=`docs/scale-batch-9-artifacts/record-n${total}-${runAt}.webm`;writeFileSync(path,data);console.log('RECORDER_RESULT',JSON.stringify({...rec,path,sha256:createHash('sha256').update(data).digest('hex')}));}}catch(e){qualityErrors.push(String(e));console.log('RECORDER_ERROR',String(e))}}
 for(let i=0;i<spots.length;i++){try{const shot=await spots[i].evaluate(()=>{const p=window.spot.call.getPublications().find(p=>p.source==='screen');return p?{id:p.id,data:window.spot.frame(p.id)}:null});if(shot?.data){const data=Buffer.from(shot.data.split(',')[1],'base64'),path=`docs/scale-batch-9-artifacts/screen-n${total}-${runAt}-${i}.png`;writeFileSync(path,data);console.log('SCREEN_FRAME',JSON.stringify({id:shot.id,path,sha256:createHash('sha256').update(data).digest('hex')}));}}catch(e){console.log('SCREEN_FRAME_ERROR',String(e))}}
 if(pubDead)qualityErrors.push(String(pubDead));
 console.log('NATIVE_ROW_RESULT',JSON.stringify({total,publishers,n,ready:count,setupErrors:errors,receiverExit:code,qualityErrors,browser:browser.version(),at:Date.now()}));if(code!==0||qualityErrors.length)process.exitCode=2;
} catch(e){console.log('NATIVE_ROW_ERROR',String(e),e.stack);process.exitCode=1;}finally{receivers?.kill('SIGTERM');pub?.kill('SIGTERM');await browser?.close();proxy.closeAllConnections();await new Promise(r=>proxy.close(r));}
