import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {start} from '../packages/server/src/index.js';

test('failed signaling bind releases native ports so a subsequent gateway can start', {timeout:15000}, async()=>{
 const blocker=createServer();
 await new Promise<void>(r=>blocker.listen(7837,'127.0.0.1',r));
 try{await assert.rejects(start({port:7837,rtcPort:50197}), /EADDRINUSE/);}
 finally{await new Promise<void>(r=>blocker.close(()=>r()));}
 const next=await start({port:7837,rtcPort:50197});
 try{assert.equal((await fetch('http://127.0.0.1:7837/health')).status,200);}
 finally{await next.close();}
});

test('native bind rejection releases earlier Workers and the meter', {timeout:15000}, async()=>{
 const {createSocket}=await import('node:dgram');
 const blocker=createSocket('udp4');
 await new Promise<void>(r=>blocker.bind(50199,'127.0.0.1',r));
 try{await assert.rejects(start({port:7838,rtcPort:50198,workerCount:2}), /bind|address already in use/i);}
 finally{await new Promise<void>(r=>blocker.close(()=>r()));}
 const next=await start({port:7838,rtcPort:50198,workerCount:2});
 await next.close();
});
