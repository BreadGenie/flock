#!/usr/bin/env python3
"""Own and bound the entire admission probe process group, including its native Worker."""
import json, os, signal, subprocess, time, sys
from pathlib import Path

def pressure():
    return {k: float(Path('/proc/pressure/'+k).read_text().split('avg10=')[1].split()[0]) for k in ('memory','cpu')}

baseline = pressure()
child = subprocess.Popen(sys.argv[1:] or ['node_modules/.bin/tsx','tests/load/admission.ts'], start_new_session=True)
started = time.monotonic()
try:
    while child.poll() is None:
        sample = pressure()
        try:
            rss = int(Path(f'/proc/{child.pid}/status').read_text().split('VmRSS:')[1].split()[0])
        except (FileNotFoundError,IndexError):
            rss = None
        print(json.dumps({'probeSupervisorPid': child.pid, 'pressure': sample, 'launcherRssKiB': rss}), flush=True)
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
