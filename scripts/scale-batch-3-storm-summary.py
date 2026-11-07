"""Count typed remote packed-SDK outcomes from the retained per-client records."""
import collections,json,re
from pathlib import Path
path=Path('docs/scale-batch-3-artifacts/remote-sdk-storm.log')
text=path.read_text()
rows=[json.loads(line[17:]) for line in text.splitlines() if line.startswith('SDK_REMOTE_STORM ')]
assert len(rows)==1
row=rows[0]
assert len(row['results'])==row['requested']
counts=collections.Counter('joined' if r['joined'] else r['code'] for r in row['results'])
print(json.dumps(dict(artifact=str(path),sourceSha=re.search(r'^SHA=(.*)$',text,re.M)[1],requested=row['requested'],connected=row['connected'],outcomes=dict(counts),grantMs=row['grantMs'],joinPhaseMs=row['joinPhaseMs'],joinSendAttempts=row['joinSendAttempts'])))
