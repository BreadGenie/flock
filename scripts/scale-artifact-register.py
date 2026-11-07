#!/usr/bin/env python3
"""Index immutable capture headers and content digests without rewriting raw logs."""
from pathlib import Path
import csv,re,hashlib
root=Path('docs/scale-batch-2-artifacts');entries=[]
for p in sorted(root.glob('*.log')):
 if p.name=='artifact-register.log':continue
 with p.open('rb') as f:
  header=f.read(8192).decode(errors='replace');f.seek(max(0,p.stat().st_size-4096));tail=f.read().decode(errors='replace')
 fields={k:(re.findall('^'+k+'=(.*)$',header,re.M) or [''])[0] for k in ('HOST','SHA','COMMAND')}
 exit=(re.findall(r'^EXIT=(.*)$',tail,re.M) or ['INCOMPLETE'])[-1]
 h=hashlib.sha256()
 with p.open('rb') as f:
  while block:=f.read(1024*1024):h.update(block)
 entries.append([p.name,fields['HOST'],fields['SHA'],exit,fields['COMMAND'],h.hexdigest()])
with (root/'commands.tsv').open('w') as f:
 writer=csv.writer(f,delimiter='\t');writer.writerow(['artifact','host','sha','exit','exact_command','artifact_sha256']);writer.writerows(entries)
assert all(row[3]!='INCOMPLETE' for row in entries),'A capture has not finished'
print('WROTE docs/scale-batch-2-artifacts/commands.tsv; every indexed capture has EXIT')
