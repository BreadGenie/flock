"""Extract recorded observations without inferring quality from requested layers."""
import json,re
from pathlib import Path
root=Path('docs/scale-batch-3-artifacts')
for name in ('gate-browser.log','gate-firefox.log'):
 text=re.sub(r'\x1b\[[0-9;]*m','',(root/name).read_text())
 metrics={}
 for label in ('SPEAKER_SWITCH_MS','QUIETER_SPEAKER_SWITCH_MS','AUDIO_REPAIR_DURING_VIDEO_DEMAND_MS','LAYER_DOWNSHIFT_MS'):
  metrics[label]=[int(n) for n in re.findall('^'+label+r' (\d+)',text,re.M)]
 for label in ('BASE_ONLY_UPLOAD','PIN_LAYERS','WARM_POOL_AFTER_NEW_SPEAKER'):
  metrics[label]=[json.loads(line[len(label)+1:]) for line in text.splitlines() if line.startswith(label+' ')]
 print(json.dumps(dict(artifact=name,sha=re.search(r'^SHA=(.*)$',text,re.M)[1],metrics=metrics,repairLines=[line for line in text.splitlines() if ' ms ' in line and not line.startswith(('SPEAKER','QUIETER','LAYER','AUDIO_'))],results=[line.strip() for line in text.splitlines() if re.match(r'\s*\d+ (passed|failed|skipped)|EXIT=',line)])))
