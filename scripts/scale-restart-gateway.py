#!/usr/bin/env python3
"""Reload only the repo-owned gateway before qualification gates; preserve its env."""
import os, signal, subprocess, time
from pathlib import Path
root=Path.cwd().resolve()
pid=int(Path('.dev/server.pid').read_text())
assert Path(f'/proc/{pid}/cwd').resolve()==root
assert b'packages/server/dist/index.js' in Path(f'/proc/{pid}/cmdline').read_bytes()
env=dict(item.split('=',1) for item in Path(f'/proc/{pid}/environ').read_bytes().decode().strip('\0').split('\0'))
os.kill(pid,signal.SIGTERM)
for _ in range(100):
    if not Path(f'/proc/{pid}/stat').exists() or Path(f'/proc/{pid}/stat').read_text().split(') ')[1].startswith('Z'): break
    time.sleep(.1)
else: raise RuntimeError('Owned gateway did not stop')
with open('.dev/server-scale-batch1.log','ab',buffering=0) as output:
    child=subprocess.Popen(['node','packages/server/dist/index.js'],env=env,stdin=subprocess.DEVNULL,stdout=output,stderr=output,start_new_session=True)
Path('.dev/server.pid').write_text(str(child.pid)+'\n')
print(f'Owned Jetbridge gateway restarted: old={pid} new={child.pid}')
