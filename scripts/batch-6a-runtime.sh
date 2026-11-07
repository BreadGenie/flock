#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
nproc
free -g
uptime -s
cat /proc/loadavg /proc/pressure/cpu /proc/pressure/memory /proc/pressure/io
./scripts/dev.sh status
./scripts/central-local.sh status
curl --fail --silent --show-error --write-out '\n' http://127.0.0.1:7880/health
curl --fail --silent --show-error --write-out '\n' -H 'Host: central.jetbridge.localhost' http://127.0.0.1:8021/api/method/ping
ps -eo pid,ppid,stat,etime,comm,args | awk '$5=="mediasoup-worke" || ($5=="node" && $0 ~ /tsx --test|playwright test/) || ($5=="pulseaudio" && $0 ~ /firefox-fault/)'
python3 - <<'PY'
import subprocess,json,re
from pathlib import Path
server_pid=int(Path('.dev/server.pid').read_text())
worker_pids=[]
for p in Path('/proc').iterdir():
    if not p.name.isdigit():continue
    try:
        status=(p/'status').read_text()
        parent=int(re.search(r'^PPid:\s+(\d+)',status,re.M)[1])
        command=(p/'cmdline').read_bytes()
        if parent==server_pid and b'mediasoup-worker' in command:worker_pids.append(int(p.name))
    except (OSError,TypeError):continue
print('DEV_GATEWAY_AND_WORKERS',json.dumps(dict(gateway=server_pid,workers=worker_pids)))
rows=[];expected=[]
for line in subprocess.check_output(['ss','-H','-lntup'],text=True).splitlines():
    local=line.split()[4]
    try:port=int(local.rsplit(':',1)[1])
    except ValueError:continue
    if (7850<=port<=7999 and port not in (7880,7881)) or 50000<=port<=50399:
        owners=[int(x) for x in re.findall(r'pid=(\d+)',line)]
        if 50000<=port<=50399 and owners and all(pid in worker_pids for pid in owners):expected.append(line)
        else:rows.append(line)
print('EXPECTED_DEV_RTC_LISTENERS',json.dumps(expected))
print('BATCH6A_TEST_LISTENERS_REMAINING',json.dumps(rows))
assert not rows
assert not Path('.dev/firefox-fault-pulse.sock').exists()
print('FIREFOX_OWNED_SOCKET_ABSENT')
PY
git rev-parse HEAD
git diff --stat
