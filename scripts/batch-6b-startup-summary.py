#!/usr/bin/env python3
import json,math
from pathlib import Path
rows=[]
for p in sorted(Path('docs/batch-6b-artifacts').glob('startup-*-p*-load[01].log')):
 text=p.read_text();samples=[json.loads(l.split(' ',1)[1]) for l in text.splitlines() if l.startswith('STARTUP_SAMPLE ')]
 if not samples:continue
 row=dict(log=str(p),samples=len(samples),exit=text.split('EXIT=')[-1].strip(),cpuPsiPeak=0)
 for line in text.splitlines():
  if line.startswith('{'):
   try:d=json.loads(line)
   except ValueError:continue
   if 'pressure' in d:row['cpuPsiPeak']=max(row['cpuPsiPeak'],d['pressure']['cpu'])
 for kind in ['audio','video']:
  values=sorted(s[kind] for s in samples);row[kind]=dict(p50=values[math.ceil(.5*len(values))-1],p95=values[math.ceil(.95*len(values))-1],max=max(values))
 rows.append(row)
print(json.dumps(rows,indent=2))
