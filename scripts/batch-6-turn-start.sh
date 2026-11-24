#!/usr/bin/env bash
set -euo pipefail
hostname
docker exec -i jetbridge-batch6-stack /work/python/bin/python3.14 - <<'PY'
from pathlib import Path
# The direct-UDP scale matrix advertises no TURN URLs. This listener only
# answers the private binding probe below and has zero relay participants.
lines=['listening-ip=127.0.0.1','listening-port=3478','stun-only','no-tls','no-dtls','no-cli','pidfile=/work/run/turn-private.pid','log-file=stdout','simple-log']
p=Path('/work/private-turn.conf');p.write_text('\n'.join(lines)+'\n');p.chmod(0o600)
PY
docker exec -d -e LD_LIBRARY_PATH=/home/t3code/projects/jetbridge/.dev/turn/lib -e JETBRIDGE_DATA_DIR=/home/t3code/projects/jetbridge/.dev/data jetbridge-batch6-stack bash -c '/home/t3code/projects/jetbridge/.dev/turn/bin/turnserver -c /work/private-turn.conf > /work/logs/turn-corrected.log 2>&1'
docker exec -i jetbridge-batch6-stack /work/python/bin/python3.14 - <<'PY'
import socket,struct,os,time,json
for _ in range(30):
 s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);s.settimeout(.25);tx=os.urandom(12);q=struct.pack('!HHI',1,0,0x2112A442)+tx
 try:
  s.sendto(q,('127.0.0.1',3478));r,addr=s.recvfrom(2048)
  assert r[:2]==b'\x01\x01' and r[4:8]==q[4:8] and r[8:20]==tx
  print('PRIVATE_TURN_BINDING',json.dumps(dict(success=True,peer=addr,bytes=len(r))));break
 except (TimeoutError,AssertionError):time.sleep(.1)
 finally:s.close()
else:raise SystemExit('Private TURN binding did not answer')
PY
docker exec jetbridge-batch6-stack ss -lntup
