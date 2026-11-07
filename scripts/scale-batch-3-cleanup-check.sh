#!/usr/bin/env bash
set -euo pipefail
./scripts/scale-final-state.sh
if ss -lntup | rg ':(7865|7866|7867|7868|7869|7870|7871|7892|7893|7894|7895|7896|7897|7898|7899|50101|50102|50103|50104|50105|50106|50107|50109|50265|50266|50267|50268|50269|50270|50271)\b'; then exit 1; fi
python3 - <<'PYPORTS'
import re,subprocess
from pathlib import Path
ports={7898,7899,50109}
for path in Path('tests').rglob('*.ts'):
 ports.update(map(int,re.findall(r'\b(?:port|rtcPort):\s*(\d{4,5})',path.read_text())))
ports-={7880,7881,3478,8020,8021,50000}
listeners=subprocess.check_output(['ss','-lntup'],text=True)
leaks=[line for line in listeners.splitlines() if any(re.search(':'+str(p)+r'\b',line) for p in ports)]
print('ALL_STATIC_TEST_PORTS_CHECKED',sorted(ports))
print('TEST_LISTENERS_REMAINING',leaks)
assert not leaks
root=int(Path('.dev/server.pid').read_text())
worker=str(Path('node_modules/mediasoup/worker/out/Release/mediasoup-worker').resolve())
workers=[]
for proc in Path('/proc').iterdir():
 if not proc.name.isdigit():continue
 try:
  command=(proc/'cmdline').read_bytes().split(b'\0')[0].decode()
  if command!=worker:continue
  pid=int(proc.name);ancestors=[];current=pid
  while current>1 and len(ancestors)<32:
   ancestors.append(current)
   current=int((Path('/proc')/str(current)/'stat').read_text().rsplit(') ',1)[1].split()[1])
  workers.append(dict(pid=pid,ancestors=ancestors))
  assert root in ancestors,('Unexpected Jetbridge Worker outside dev stack',pid,ancestors)
 except (FileNotFoundError,ProcessLookupError):pass
print('DEV_STACK_WORKER_ANCESTRY',workers)
assert workers
PYPORTS
printf 'NO_BATCH3_TEST_LISTENERS\n'
ssh -F /dev/null -i ~/.ssh/runway-experiments-20261010 -o IdentitiesOnly=yes root@103.48.90.155 'set -e
hostname
python3 - <<'"'"'PY'"'"'
from pathlib import Path
owned=[str(p) for prefix in ("jetbridge-batch2.","jetbridge-batch3-sdk.") for p in Path("/tmp").glob(prefix+"*")]
print("OWNED_TMP_REMAINING",owned)
assert not owned
PY
if docker ps -a --format "{{.Names}}" | grep -E "^jetbridge-batch(2|3)"; then exit 1; fi
if pgrep -af "^(/tmp/jetbridge-batch(2|3)[.].*/receivers|node /work/sdk-storm-client.cjs)"; then exit 1; fi
printf "NO_BATCH3_REMOTE_CONTAINERS_OR_CLIENTS\n"'
ssh -F /dev/null -i ~/.ssh/runway-experiments-20261010 -o IdentitiesOnly=yes root@103.48.90.155 python3 - < scripts/scale-port-check.py
