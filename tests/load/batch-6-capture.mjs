import {server as proxy} from './batch-6-proxy.mjs';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
const base='http://127.0.0.1:17898',direct='http://103.48.90.155:7898',room=await(await fetch(direct+'/room')).text();
const b=await chromium.launch({headless:true,args:['--no-sandbox','--use-fake-device-for-media-stream=fps=30','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
try{
 const p=await b.newPage();await p.goto(base);await p.waitForFunction(()=>typeof window.startProbe==='function');
 await p.evaluate(room=>window.startProbe({room,publisher:true,publisherSubject:'capture-source',microphone:true,camera:true,screen:true,microphoneGain:0.2}),room);
 for(let layer=0;layer<3;layer++){
  const dir=`.dev/scale-batch-6/capture/layer${layer}`;mkdirSync(dir,{recursive:true});
  const c=spawn('.dev/scale-batch-2/receivers',['-url',direct,'-room',room,'-n','1','-hold','15s','-warmup','10s','-camera-layer',String(layer),'-capture-dir',dir],{stdio:'inherit'});
  const code=await new Promise(r=>c.once('exit',r));if(code)throw Error('Capture receiver exit '+code);
  console.log('CAPTURE_SENDER',layer,JSON.stringify(await p.evaluate(()=>window.controller.senderStats())));
 }
}finally{await b.close();proxy.closeAllConnections();await new Promise(r=>proxy.close(r));}
