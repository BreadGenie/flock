import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {captionConfig} from '../packages/live-speech/src/config.js';
test('caption configuration is optional and requires paired URL/key-file configuration',()=>{
 assert.equal(captionConfig({}),undefined);assert.throws(()=>captionConfig({STT_URL:'http://localhost'}));
 assert.throws(()=>captionConfig({STT_URL:'http://inline:credential@localhost',STT_API_KEY_FILE:'/does-not-exist'}),/Invalid STT_URL/);
});
test('caption configuration loads a key only from its file and strips URL paths',()=>{
 const dir=mkdtempSync(join(tmpdir(),'jetbridge-caption-config-'));
 try{const path=join(dir,'key');writeFileSync(path,'stand-in\n',{mode:0o600});assert.deepEqual(captionConfig({STT_URL:'ws://127.0.0.1:1234/v1/realtime',STT_API_KEY_FILE:path}),{url:'ws://127.0.0.1:1234',key:'stand-in',language:'auto'});}finally{rmSync(dir,{recursive:true});}
});

test('caption configuration accepts an explicit language shared with Meet',()=>{
 const dir=mkdtempSync(join(tmpdir(),'jetbridge-caption-config-'));
 try{
  const path=join(dir,'key');
  writeFileSync(path,'stand-in',{mode:0o600});
  const env={STT_URL:'http://127.0.0.1',STT_API_KEY_FILE:path};
  assert.equal(captionConfig({...env,NEMOTRON_LANGUAGE:'en-US'})?.language,'en-US');
 }finally{rmSync(dir,{recursive:true});}
});
