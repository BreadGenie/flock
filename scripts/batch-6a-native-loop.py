#!/usr/bin/env python3
"""Repeat the real UDP positive control at bounded suite-like concurrency."""
import argparse,asyncio,json,os,re,signal
from pathlib import Path

p=argparse.ArgumentParser()
p.add_argument('--runs',type=int,default=32)
p.add_argument('--concurrency',type=int,default=8)
p.add_argument('--label',required=True)
p.add_argument('--test-file',default='tests/authority-pipe.test.ts')
a=p.parse_args()
assert 1<=a.runs<=1000 and 1<=a.concurrency<=8
out=Path('docs/batch-6a-artifacts')/a.label
out.mkdir(exist_ok=False)
async def main():
    sem=asyncio.Semaphore(a.concurrency)
    async def run(i):
        async with sem:
            log=out/f'case-{i:03}.log'
            args=['./scripts/scale-evidence.sh',str(log),'node_modules/.bin/tsx','--test','--test-reporter=tap','--test-name-pattern=SIGSTOP: transport-1 lease stops',a.test_file]
            child=await asyncio.create_subprocess_exec(*args,start_new_session=True)
            try:code=await asyncio.wait_for(child.wait(),30)
            except asyncio.TimeoutError:
                os.killpg(child.pid,signal.SIGKILL)
                await child.wait();code=124
            raw=log.read_text()
            names=re.findall(r'^not ok .+$',raw,re.M)
            row=dict(run=i,exit=code,nonOk=names,log=str(log))
            print('NATIVE_CONTROL_LOOP_CASE',json.dumps(row),flush=True)
            return row
    rows=await asyncio.gather(*(run(i) for i in range(1,a.runs+1)))
    summary=dict(runs=a.runs,concurrency=a.concurrency,passed=sum(r['exit']==0 for r in rows),failed=sum(r['exit']!=0 for r in rows))
    (out/'results.json').write_text(json.dumps(dict(summary=summary,cases=rows),indent=2)+'\n')
    print('NATIVE_CONTROL_LOOP',json.dumps(summary),flush=True)
    return int(summary['failed']>0)
raise SystemExit(asyncio.run(main()))
