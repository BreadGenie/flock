#!/usr/bin/env python3
"""Own and bound the entire admission probe process group, including its native Worker."""
import json, os, signal, subprocess, time, sys, threading, builtins, urllib.request
from pathlib import Path

def pressure():
    return {k: float(Path('/proc/pressure/'+k).read_text().split('avg10=')[1].split()[0]) for k in ('memory','cpu')}

def processes(root):
    rows = {}
    for entry in Path('/proc').iterdir():
        if not entry.name.isdigit(): continue
        try:
            stat = (entry/'stat').read_text().split(') ',1)[1].split()
            status = (entry/'status').read_text()
            rows[int(entry.name)] = dict(pid=int(entry.name), parent=int(stat[1]), cpuTicks=int(stat[11])+int(stat[12]), rssKiB=int(status.split('VmRSS:')[1].split()[0]), comm=(entry/'comm').read_text().strip(), args=(entry/'cmdline').read_bytes().replace(b'\0',b' ').decode(errors='replace'))
        except (FileNotFoundError,ProcessLookupError,PermissionError,IndexError): pass
    owned = {root}
    while True:
        found = {pid for pid,row in rows.items() if row['parent'] in owned}
        if found <= owned: break
        owned |= found
    return [row for pid,row in rows.items() if pid in owned]

# One writer owns stdout. Copy complete child lines while serializing samples.
output_lock = threading.Lock()
def print(*args, **kwargs):
    with output_lock:
        builtins.print(*args, **kwargs)
def forward(stream):
    for line in stream:
        with output_lock:
            sys.stdout.write(line)
            sys.stdout.flush()

baseline = pressure()
child = subprocess.Popen(sys.argv[1:] or ['node_modules/.bin/tsx','tests/load/admission.ts'], start_new_session=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
reader = threading.Thread(target=forward, args=(child.stdout,), daemon=True)
reader.start()
health_stop=threading.Event()
def health_samples():
    while not health_stop.is_set():
        try:
            with urllib.request.urlopen(os.environ['PROBE_WORKER_HEALTH_URL'],timeout=2) as response:
                print(json.dumps({'workerHealth':json.load(response),'monotonic':time.monotonic()}),flush=True)
        except Exception as error:
            print(json.dumps({'workerHealthUnavailable':str(error),'monotonic':time.monotonic()}),flush=True)
        health_stop.wait(1)
health_reader=None
if os.environ.get('PROBE_WORKER_HEALTH_URL'):
    health_reader=threading.Thread(target=health_samples,daemon=True);health_reader.start()
started = time.monotonic()
try:
    while child.poll() is None:
        sample = pressure()
        try:
            rss = int(Path(f'/proc/{child.pid}/status').read_text().split('VmRSS:')[1].split()[0])
        except (FileNotFoundError,IndexError):
            rss = None
        print(json.dumps({'probeSupervisorPid': child.pid, 'network': {name:Path('/proc/net/'+name).read_text() for name in ('dev','snmp','udp')}, 'pressure': sample, 'launcherRssKiB': rss, 'ownedProcesses': processes(child.pid), 'elapsedSeconds': time.monotonic()-started, 'controlProcesses': processes(int(Path('.dev/control-bench/control.pid').read_text())), 'databaseProcesses': processes(int(Path('.dev/control-bench/mariadb.pid').read_text()))}), flush=True)
        if os.environ.get('PROBE_QUIET_MEET') == '1':
            for proc in Path('/proc').iterdir():
                if not proc.name.isdigit(): continue
                try:
                    command = (proc/'cmdline').read_bytes().replace(b'\0', b' ')
                    if b'e2e/meet' in command and (command.startswith(b'node ') or b'/node ' in command):
                        print('COMPETING_MEET_STOP', proc.name, command.decode(errors='replace'), flush=True)
                        raise RuntimeError('Competing Meet suite started during measurement')
                except (FileNotFoundError, PermissionError, ProcessLookupError): pass
        if os.environ.get('PROBE_WORKER_RSS_KIB'):
            peak=max((row['rssKiB'] for row in processes(child.pid) if row['comm'].startswith('mediasoup')),default=0)
            if peak>int(os.environ['PROBE_WORKER_RSS_KIB']):
                print('WORKER_RSS_STOP',peak,flush=True)
                raise RuntimeError('Native worker exceeded regression RSS budget')
        if sample['memory'] > baseline['memory']+.1 or sample['cpu'] > 50 or time.monotonic()-started > float(os.environ.get('PROBE_DEADLINE_SECONDS','120')):
            raise RuntimeError('Admission probe exceeded pressure/deadline budget')
        time.sleep(1)
    raise SystemExit(child.returncode)
finally:
    # Kill only the new session we own; never match global process names.
    try:
        os.killpg(child.pid,signal.SIGTERM)
        child.wait(timeout=3)
    except ProcessLookupError:
        pass
    except subprocess.TimeoutExpired:
        os.killpg(child.pid,signal.SIGKILL)
        child.wait()

    health_stop.set()
    if health_reader: health_reader.join(timeout=3)
    reader.join(timeout=5)
    if reader.is_alive():
        raise RuntimeError("Collector output did not drain")
