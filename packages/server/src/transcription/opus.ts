import {spawn} from 'node:child_process';

const TIMEOUT_MS=10_000;
// A 10 s segment at 32 kbit/s is about 40 KB; anything near this is not Opus.
const MAX_OUTPUT_BYTES=1024**2;

/** Ogg Opus for one segment of 24 kHz mono s16le PCM. Control decodes it back
 * for the transcription worker (apps/flock_control/.../processing/audio.py). */
export function opusEncoder(ffmpeg:string){
 return (pcm:Buffer)=>new Promise<Buffer>((resolve,reject)=>{
  const child=spawn(ffmpeg,['-nostdin','-v','error','-f','s16le','-ar','24000','-ac','1','-i','pipe:0',
   '-c:a','libopus','-b:a','32k','-application','voip','-f','ogg','pipe:1'],{stdio:['pipe','pipe','ignore']});
  const chunks:Buffer[]=[];
  let bytes=0;
  const timeout=setTimeout(()=>child.kill('SIGKILL'),TIMEOUT_MS);
  child.stdout.on('data',(chunk:Buffer)=>{
   bytes+=chunk.length;
   if(bytes>MAX_OUTPUT_BYTES)child.kill('SIGKILL');
   else chunks.push(chunk);
  });
  child.once('error',error=>{clearTimeout(timeout);reject(error);});
  child.once('close',code=>{
   clearTimeout(timeout);
   if(code===0&&bytes>0&&bytes<=MAX_OUTPUT_BYTES)resolve(Buffer.concat(chunks));
   else reject(Error('Opus encoding failed'));
  });
  child.stdin.on('error',()=>{});
  child.stdin.end(pcm);
 });
}
