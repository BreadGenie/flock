#!/usr/bin/env python3
"""One sequential health-checked full gate, with exact raw failures and source SHA."""
import subprocess,json,sys,os,time,re
from pathlib import Path
out=Path('docs/scale-batch-6-artifacts')/('gate-'+(sys.argv[1] if len(sys.argv)>1 else 'final'))
if out.exists():raise SystemExit('Refusing to overwrite a gate')
out.mkdir(parents=True)
sha=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip();results=[]
commands=[('control',['./scripts/control-bench.sh','test']),('build',['yarn','build']),('packages',['yarn','test:packages']),('node-1',['yarn','test']),('node-2',['yarn','test']),('chromium',['env','PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64','RUN_AUTHORITY_FAULT=1','JETBRIDGE_CENTRAL_LIVE=1','yarn','test:browser']),('firefox',['./scripts/firefox-faults.sh']),('crash',['env','PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64','RUN_RECOVERY_CRASH=1','yarn','test:browser','tests/browser/recovery-crash.spec.ts'])]
for name,cmd in commands:
 if subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()!=sha:raise SystemExit('HEAD changed during gate')
 if subprocess.run(['git','diff','--exit-code','--quiet']).returncode or subprocess.run(['git','diff','--cached','--exit-code','--quiet']).returncode:raise SystemExit('Tracked source changed during gate')
 if name in ['chromium','firefox','crash']:
  health=out/(name+'-health.log');code=subprocess.run(['./scripts/scale-evidence.sh',str(health),'./scripts/check-stack.sh']).returncode
  results.append(dict(name=name+'-health',exit=code,artifact=str(health)))
  if code:continue
 began=time.time();log=out/(name+'.log');code=subprocess.run(['./scripts/scale-evidence.sh',str(log),*cmd]).returncode
 raw=log.read_text();nonok=[l for l in raw.splitlines() if re.search(r'^not ok |^\s*\d+\) .*›|^\s*FAILED |^✖ ',l)]
 results.append(dict(name=name,command=cmd,exit=code,seconds=time.time()-began,sha=sha,artifact=str(log),nonOkLines=nonok))
 print('BATCH6_GATE',name,'exit',code,flush=True)
 if name=='packages':subprocess.run(['git','restore','examples/react-meeting/package-lock.json','examples/vue-meeting/package-lock.json','examples/two-person/package-lock.json'],check=True)
 (out/'results.json').write_text(json.dumps(dict(sha=sha,results=results),indent=2))
status=int(any(r['exit'] for r in results));(out/'results.json').write_text(json.dumps(dict(sha=sha,exit=status,results=results),indent=2));raise SystemExit(status)
