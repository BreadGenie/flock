#!/usr/bin/env bash
# Core services only. Never edits bench configuration; normal service runtime writes apply.
set -euo pipefail
umask 077
exec python3 - "$@" <<'PY'
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import time

BENCH = Path('/home/t3code/projects/exp/fc-bench')
STATE = Path('/home/t3code/projects/jetbridge/.dev/fc-baseline')
DB = BENCH / 'vendor/mariadb-11.8.6-linux-systemd-x86_64'
PILOT = [str(BENCH / 'env/bin/python'), '-m', 'frappe.utils.bench_helper', 'frappe']
SERVICES = {
    'mariadb': (3308, [str(DB / 'bin/mariadbd'), '--no-defaults', f'--basedir={DB}',
        f'--datadir={BENCH}/mysql-11.8', f'--socket={STATE}/mysql.sock',
        f'--pid-file={STATE}/mysql.pid', '--bind-address=127.0.0.1', '--port=3308',
        '--character-set-server=utf8mb4', '--collation-server=utf8mb4_unicode_ci',
        '--innodb-buffer-pool-size=256M'], BENCH),
    'redis-cache': (13002, ['/home/t3code/.local/opt/system/usr/bin/redis-server', 'config/redis_cache.conf', '--dir', str(STATE),
        '--pidfile', str(STATE / 'redis_cache.pid'), '--daemonize', 'no', '--logfile', ''], BENCH),
    'redis-queue': (11002, ['/home/t3code/.local/opt/system/usr/bin/redis-server', 'config/redis_queue.conf', '--dir', str(STATE),
        '--pidfile', str(STATE / 'redis_queue.pid'), '--daemonize', 'no', '--logfile', ''], BENCH),
    'atlas-web': (8002, [*PILOT, '--site', 'atlas.localhost', 'serve', '--host',
        '127.0.0.1', '--port', '8002', '--noreload'], BENCH / 'sites'),
    'central-web': (8003, [*PILOT, '--site', 'central.localhost', 'serve', '--host',
        '127.0.0.1', '--port', '8003', '--noreload'], BENCH / 'sites'),
}

def identity(pid):
    try:
        # starttime plus executable guards against stale/reused PIDs.
        fields = Path(f'/proc/{pid}/stat').read_text().rsplit(')', 1)[1].split()
        if fields[0] == 'Z':
            return None
        return {'pid': pid, 'starttime': fields[19], 'exe': os.readlink(f'/proc/{pid}/exe')}
    except (FileNotFoundError, ProcessLookupError, PermissionError):
        return None

def owned(name):
    try:
        record = json.loads((STATE / f'{name}.json').read_text())
        return record if identity(record['pid']) == record else None
    except (FileNotFoundError, ValueError, KeyError):
        return None

def listening(port):
    with socket.socket() as sock:
        sock.settimeout(0.2)
        return sock.connect_ex(('127.0.0.1', port)) == 0

if len(sys.argv) != 2 or sys.argv[1] not in ('start', 'stop', 'status'):
    sys.exit('usage: fc-baseline.sh start|stop|status')
action = sys.argv[1]
if action == 'status':
    for name, (port, _, _) in SERVICES.items():
        record = owned(name)
        print(name + ": " + ("PID {}, {}".format(record["pid"], record["exe"]) if record else "no owned process")
              + f'; port {port}: ' + ('listening' if listening(port) else 'closed'))
    sys.exit(0)
STATE.mkdir(parents=True, exist_ok=True)
os.chmod(STATE, 0o700)
# Serialize lifecycle operations without holding the lock in child services.
import fcntl
lock = (STATE / 'lifecycle.lock').open('a')
fcntl.flock(lock, fcntl.LOCK_EX)
if action == 'stop':
    failed = False
    for name in reversed(SERVICES):
        record = owned(name)
        if not record:
            print(f'{name}: no owned process; untouched')
            continue
        pid = record['pid']
        if os.getpgid(pid) != pid:
            sys.exit(f'{name}: unexpected process group; refusing stop')
        os.killpg(pid, signal.SIGTERM)
        for _ in range(300):
            if identity(pid) != record:
                break
            time.sleep(0.1)
        else:
            print(f'{name}: still exiting; no SIGKILL sent')
            failed = True
            continue
        (STATE / f'{name}.json').unlink(missing_ok=True)
        print(f'{name}: stopped')
    sys.exit(1 if failed else 0)
# Refuse all starts if any port belongs to an untracked process.
for name, (port, _, _) in SERVICES.items():
    if listening(port) and not owned(name):
        sys.exit(f'{name}: port {port} occupied by an untracked process; refusing start')
env = os.environ.copy()
for key in ('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy'):
    env.pop(key, None)
env['NO_PROXY'] = env['no_proxy'] = '127.0.0.1,localhost,atlas.localhost,central.localhost'
failed = False
for name, (port, command, cwd) in SERVICES.items():
    if owned(name):
        print(f'{name}: already owned; unchanged')
        continue
    service_env = env.copy()
    if name.startswith('redis-'):
        service_env['LD_LIBRARY_PATH'] = '/home/t3code/.local/opt/system/usr/lib/x86_64-linux-gnu'
    with (STATE / f'{name}.log').open('ab') as log:
        process = subprocess.Popen(command, cwd=cwd, env=service_env, stdin=subprocess.DEVNULL,
                                   stdout=log, stderr=log, start_new_session=True)
    # exec may change /proc/exe; wait for readiness before recording identity.
    for _ in range(150):
        if process.poll() is not None or listening(port):
            break
        time.sleep(0.1)
    record = identity(process.pid)
    if record:
        (STATE / f'{name}.json').write_text(json.dumps(record) + '\n')
    if process.poll() is not None or not listening(port):
        print(f'{name}: startup failed/not ready; see {STATE}/{name}.log', flush=True)
        failed = True
    else:
        print(f'{name}: started PID {process.pid}, port {port}', flush=True)
sys.exit(1 if failed else 0)
PY
