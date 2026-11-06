// Compile the pinned worker schema with its own flatc; generated files stay ignored.
import {readdirSync,mkdirSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
const root=resolve('node_modules/mediasoup');
const sub=resolve(root,'worker/out/Release/build/subprojects');
const flatc=resolve(sub,readdirSync(sub).find(n=>n.startsWith('flatbuffers-')),'flatc');
const out=resolve('.dev/mediasoup-fbs');
rmSync(out,{recursive:true,force:true});mkdirSync(out,{recursive:true});
for(const f of readdirSync(resolve(root,'worker/fbs')).filter(f=>f.endsWith('.fbs')))
 execFileSync(flatc,['--ts','--ts-no-import-ext','--gen-object-api','-o',out,resolve(root,'worker/fbs',f)],{stdio:'inherit'});
execFileSync(resolve('node_modules/.bin/tsc'),['--target','ES2020','--module','commonjs','--skipLibCheck','--declaration','--rootDir',out,'--outDir',resolve(root,'node/lib'),...readdirSync(resolve(out,'fbs')).filter(f=>f.endsWith('.ts')).map(f=>resolve(out,'fbs',f))],{stdio:'inherit'});
rmSync(out,{recursive:true,force:true});
