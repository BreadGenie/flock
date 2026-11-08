#!/usr/bin/env python3
"""Timestamp existing gateway trace lines without changing its process/state."""
import json
import sys
import time

deadline=time.monotonic()+float(sys.argv[1] if len(sys.argv)>1 else 300)
with open('.dev/server.log') as log:
    log.seek(0,2)
    while time.monotonic()<deadline:
        line=log.readline()
        if not line:
            time.sleep(.05)
            continue
        if not line.startswith('SCALE_'):
            continue
        tag,data=line.split(' ',1)
        print('CONTROL_TIMING_OBSERVATION',json.dumps(dict(observed_at=int(time.time()*1000),tag=tag,data=json.loads(data))),flush=True)
