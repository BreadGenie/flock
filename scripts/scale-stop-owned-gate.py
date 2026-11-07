"""Stop only the explicitly identified, inspected hung batch-3 gate tree."""
import json,os,signal,time
from pathlib import Path
root=851429
cwd=Path.cwd()
def details(pid):
 p=Path('/proc')/str(pid)
 stat=(p/'stat').read_text().rsplit(') ',1)[1].split()
 return dict(pid=pid,parent=int(stat[1]),args=(p/'cmdline').read_bytes().replace(b'\0',b' ').decode(),cwd=str((p/'cwd').resolve()))
r=details(root)
assert r['cwd']==str(cwd) and r['args']=='bash ./scripts/scale-batch-3-gates.sh ',r
processes={}
for p in Path('/proc').iterdir():
 if p.name.isdigit():
  try:processes[int(p.name)]=details(int(p.name))
  except (OSError,ProcessLookupError):pass
owned={root}
while True:
 children={pid for pid,p in processes.items() if p['parent'] in owned}
 if children<=owned:break
 owned|=children
print('OWNED_TREE',json.dumps([processes[p] for p in sorted(owned)]),flush=True)
assert all(processes[p]['cwd']==str(cwd) for p in owned)
os.kill(root,signal.SIGTERM)
# Preserve the evidence wrapper so it can append the child's actual exit.
for pid in sorted(owned-{root},reverse=True):
 if 'scale-evidence.sh ' in processes[pid]['args']:continue
 try:os.kill(pid,signal.SIGTERM)
 except ProcessLookupError:pass
print('OWNED_GATE_TERMINATED',flush=True)
