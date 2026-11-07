#!/usr/bin/env python3
"""Nearest-rank startup quantiles; failures never become successful samples."""
import json,math
from pathlib import Path
rows=[]
for path in sorted(Path('docs/scale-batch-4-artifacts').glob('latency-*-p*-load[01].log')):
 samples=[json.loads(s.split(' ',1)[1]) for s in path.read_text().splitlines() if s.startswith('STARTUP_SAMPLE ')]
 if not samples:continue
 row={'artifact':str(path),'profile':path.name.split('-')[1],'publishers':samples[0]['publishers'],'load':samples[0]['load'],'completed':len(samples),'exit':path.read_text().split('EXIT=')[-1].strip()}
 for kind in ('audio','video'):
  values=sorted(s[kind] for s in samples)
  row[kind]={'p50':values[math.ceil(len(values)*.5)-1],'p95':values[math.ceil(len(values)*.95)-1],'max':max(values)}
 rows.append(row)
print(json.dumps(rows,indent=2))
