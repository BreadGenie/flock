import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';

test('operator CLI preserves exact UTF-8 checkpoint bytes including CRLF',async()=>{
 const dir=mkdtempSync(join(process.cwd(),'.dev/quarantine-cli-'));
 const raw='{\r\n  "source_id": "µ-source",\r\n  "sequence": "1"\r\n}\r\n';
 writeFileSync(join(dir,'checkpoint.json'),raw);writeFileSync(join(dir,'operator'),'jbop_test-only');
 let received:any;
 const server=createServer(async(req,res)=>{let body='';for await(const b of req)body+=b;received=JSON.parse(body);res.setHeader('content-type','application/json');res.end(JSON.stringify({accepted:true,quantity:'0',receipt:'test-receipt'}));});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 try{
  const child=spawn('python3',['scripts/quarantine-checkpoint.py','--checkpoint',join(dir,'checkpoint.json'),'--reason','Reviewed invalid window','--operator-credential-file',join(dir,'operator'),'--control',`http://127.0.0.1:${(server.address() as {port:number}).port}`],{stdio:['ignore','pipe','pipe']});
  let output='';child.stderr.on('data',s=>output+=s);const [code]=await once(child,'exit');assert.equal(code,0,output);
  assert.equal(received.checkpoint,raw);assert.equal(received.reason,'Reviewed invalid window');
 }finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(dir,{recursive:true,force:true});}
});
