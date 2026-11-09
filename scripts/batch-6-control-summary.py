#!/usr/bin/env python3
import json,math,re,collections
from pathlib import Path
rows={250:'paced-n500-previous-host.log',500:'paced-n750-previous-host.log',750:'paced-n1000-previous-host.log',1000:'matrix-final-host.log','storm-preissued':'storm-preissued-host.log','storm-fresh':'storm-fresh-host.log'}
def pct(v):
 v=sorted(v);return dict(n=len(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],max=v[-1])if v else dict(n=0)
out=[]
for label,name in rows.items():
 p=Path('docs/scale-batch-6-artifacts')/name;groups=collections.defaultdict(list)
 for l in p.open():
  if l.startswith('SCALE_CONTROL '):
   x=json.loads(l.partition(' ')[2]);groups[x['method']].append(x)
 methods={}
 for k,v in groups.items():
  methods[k]=dict(elapsedMs=pct([r['elapsedMs']for r in v]),status=dict(collections.Counter(str(r['status'])for r in v)))
  for metric in ['control','project_lock']:
   methods[k][metric+'Ms']=pct([float(m.group(1))for r in v if (m:=re.search(metric+r';dur=([0-9.]+)',r.get('serverTiming')or''))])
 out.append(dict(run=label,path=str(p),completedCalls=methods))
print(json.dumps(out,indent=2))
