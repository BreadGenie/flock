"""Report exact summary rows and layer events; never infer unobserved layers."""
import json,re
from pathlib import Path
from collections import Counter,defaultdict
from scale_records import read_records
root=Path('docs/scale-batch-3-artifacts')
rows=[json.loads(line) for line in (root/'summary.log').read_text().splitlines() if line.startswith('{"activateLock')]
baseline=[r['summary'] for r in json.load(open('docs/scale-batch-2-summary.json'))]
for row in rows:
 name=Path(row['artifact']).name
 old=next(s for s in baseline if Path(s['artifact']).name==name.replace('final-','').replace('grid-','grid-twcc-'))
 layers=defaultdict(list);invalid=0
 for line in Path(row['artifact']).read_text().splitlines():
  if not line.startswith('{"consumerLayers"'):continue
  try:
   event=json.loads(line);d=event['consumerLayers'];layers[(event['receiver'],d['producerId'])].append(d)
  except (ValueError,KeyError):invalid+=1
 records,_,_=read_records(Path(row['artifact']).read_text())
 paths=[p for p in records if 'producer'in p and 'packets'in p]
 checks={'holdPacketsBelow2':sum(p['holdPackets']<2 for p in paths),'holdVideoFramesBelow2':sum(p['kind']=='video' and p['holdFrames']<2 for p in paths),'payloadFlat':sum(p['payloadChanges']==0 for p in paths),'rawSummary':[r for r in records if 'requested'in r]}
 counts=Counter()
 for states in layers.values():
  for state in states:
   if state.get('layers') is not None:counts[(state['layers']['spatialLayer'],state['layers']['temporalLayer'])]+=1
 print(json.dumps({'pathChecks':checks,'row':name,'sha':row['sha'],'exit':row['exit'],'before':{'joins':old['joins'],'paths':old['paths'],'fps':old['media']['videoHoldFps']['p50'],'noHoldProgress':old['media']['noHoldProgress']},'after':{'joins':row['joins'],'paths':row['paths'],'fps':row['media']['videoHoldFps']['p50'],'noHoldProgress':row['media']['noHoldProgress'],'readyP95':row['joinMs']['readyMs']['p95']},'layerEvents':{'invalidLines':invalid,'pathsWithEvents':len(layers),'distribution':{f'S{k[0]}T{k[1]}':v for k,v in counts.items()}},'perPathLayers':[{'receiver':key[0],'producerId':key[1],'events':value} for key,value in layers.items()]}))
