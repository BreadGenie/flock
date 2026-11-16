import {writeFile,rm} from 'node:fs/promises';
export async function shareSession(file:string,start:()=>Promise<{origin:string;close:()=>Promise<void>}>,verify:(origin:string)=>Promise<void>){
 let resource:Awaited<ReturnType<typeof start>>|undefined,closed=false;
 const stop=async()=>{if(closed)return;closed=true;try{await resource?.close()}finally{await rm(file,{force:true})}};
 try{
  await writeFile(file,JSON.stringify({phase:'starting'}),{mode:0o600});
  resource=await start();await verify(resource.origin);
  await writeFile(file,JSON.stringify({phase:'ready',origin:resource.origin}),{mode:0o600});return stop;
 }catch(error){await stop();throw error}
}
