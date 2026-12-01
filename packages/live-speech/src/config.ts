import {readFileSync} from 'node:fs';
export function captionConfig(env:NodeJS.ProcessEnv=process.env){
 if(!env.STT_URL&&!env.STT_API_KEY_FILE)return undefined;
 if(!env.STT_URL||!env.STT_API_KEY_FILE)throw Error('Captions require STT_URL and STT_API_KEY_FILE');
 const url=new URL(env.STT_URL);
 if(!['http:','https:','ws:','wss:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('Invalid STT_URL');
 const key=readFileSync(env.STT_API_KEY_FILE,'utf8').trim();
 if(!key||key.length>4096||/[\r\n]/.test(key))throw Error('Invalid caption key file');
 const language=env.NEMOTRON_LANGUAGE?.trim()||'auto';
 return {url:url.origin,key,language};
}
