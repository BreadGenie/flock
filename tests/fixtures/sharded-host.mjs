import {start} from '../../packages/server/dist/index.js';
const app=await start({port:7859,rtcPort:50174,workerCount:Number(process.env.SHARDED_WORKERS??2),roomWorkerParticipantLimit:1,testParticipantLimit:8,testFaults:true});
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>void app.close().then(()=>process.exit(0)));
