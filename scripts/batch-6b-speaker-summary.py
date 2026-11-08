#!/usr/bin/env python3
import json,re,math
from pathlib import Path
result=[]
for browser in ['chromium','firefox']:
 p=Path(f'docs/batch-6b-artifacts/speaker-{browser}.log')
 clean=re.sub(r'\x1b\[[0-9;]*m','',p.read_text())
 samples=[json.loads(line.split(' ',1)[1]) for line in clean.splitlines() if line.startswith('SPEAKER_TIMING_PROOF ')]
 values=sorted(v for s in samples for v in (s['switchMs'],s['quietSwitchMs']))
 result.append(dict(browser=browser,switches=len(values),p50=values[math.ceil(.5*len(values))-1],p95=values[math.ceil(.95*len(values))-1],max=max(values),failures=[json.loads(line.split(' ',1)[1]) for line in clean.splitlines() if line.startswith('SPEAKER_TIMING_FAILURE ')]))
print(json.dumps(result,indent=2))
