#!/usr/bin/env python3
"""Inventory raw evidence without inventing provenance for copied sidecars."""
import gzip,hashlib,json
from pathlib import Path
root=Path('docs/scale-batch-6-artifacts');rows=[]
for p in sorted(root.rglob('*')):
 if not p.is_file() or p.name in ['proof-index.json','SHA256SUMS']:continue
 raw=p.read_bytes();row=dict(path=str(p),bytes=len(raw),sha256=hashlib.sha256(raw).hexdigest())
 if p.name.endswith(('.log','.log.gz')):
  content=(gzip.decompress(raw)if p.name.endswith('.gz')else raw).decode(errors='replace');lines=content.splitlines()
  row.update({key:next((l[len(key)+1:]for l in lines if l.startswith(key+'=')),None)for key in ['HOST','SHA','COMMAND','EXIT']})
  row['sidecarWithoutCommandHeader']=row['COMMAND']is None
 rows.append(row)
(root/'proof-index.json').write_text(json.dumps(dict(artifacts=rows),indent=2)+'\n')
(root/'SHA256SUMS').write_text(''.join(f"{r['sha256']}  {r['path']}\n"for r in rows))
print('BATCH6_PROOF_INDEX',len(rows),'artifacts')
