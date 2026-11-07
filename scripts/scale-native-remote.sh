#!/usr/bin/env bash
# Binary built locally using the pinned Go toolchain. No remote toolchain/host installs.
set -euo pipefail
hostname
printf 'SOURCE_SHA=%s N=%s BURST=%s ROOM=%s\n' "$SOURCE_SHA" "$N" "$BURST" "$ROOM"
original_nofile=$(ulimit -Sn)
printf 'NOFILE_BEFORE=%s HARD=%s\n' "$original_nofile" "$(ulimit -Hn)"
work=$(mktemp -d /tmp/jetbridge-batch2.XXXXXX)
cleanup(){ status=$?;trap - EXIT;[[ -z ${monitor:-} ]] || kill "$monitor" 2>/dev/null || true;[[ -z ${client:-} ]] || kill "$client" 2>/dev/null || true;wait || true;rm -rf "$work";ulimit -Sn "$original_nofile";printf 'NOFILE_AFTER=%s\n' "$(ulimit -Sn)";sysctl net.core.rmem_max net.core.wmem_max;docker ps -a --no-trunc;docker images -q | wc -l;ls /tmp;printf 'REMOTE_EXIT=%s\n' "$status";exit "$status"; }
trap cleanup EXIT
printf 'OWNED_WORK=%s\n' "$work"
ulimit -Sn 8192
printf 'NOFILE_RUN=%s\n' "$(ulimit -Sn)"
sysctl net.core.rmem_max net.core.wmem_max
docker ps -a --no-trunc
docker images -q | wc -l
ls /tmp
cat /proc/net/{dev,snmp}
python3 -c 'import urllib.request; print("DIRECT_HTTP_ROOM", urllib.request.urlopen("http://103.48.90.246:7898/room", timeout=5).read().decode())'
cat > "$work/receivers"
chmod 700 "$work/receivers"
"$work/receivers" -url http://103.48.90.246:7898 -room "$ROOM" -n "$N" -burst "$BURST" -hold 10s &
client=$!
(
 while kill -0 "$client" 2>/dev/null;do
  python3 - "$client" <<'SAMPLE'
import json,time,sys,os
from pathlib import Path
p=Path('/proc')/sys.argv[1]
try:
 print(json.dumps(dict(remoteSample=True,monotonic=time.monotonic(),clockTicks=os.sysconf('SC_CLK_TCK'),stat=(p/'stat').read_text(),status=(p/'status').read_text(),pressure={k:Path('/proc/pressure/'+k).read_text() for k in ('cpu','memory')},network={k:Path('/proc/net/'+k).read_text() for k in ('dev','snmp','udp')})),flush=True)
except FileNotFoundError:pass
SAMPLE
  if ! python3 -c 'from pathlib import Path; import sys; p=lambda k:float(Path("/proc/pressure/"+k).read_text().split("avg10=")[1].split()[0]);sys.exit(p("cpu")>50 or p("memory")>0.1)';then echo PRESSURE_STOP;kill "$client";exit 3;fi
  sleep 1
 done
) & monitor=$!
set +e
wait "$client";status=$?
set -e
cat /proc/net/{dev,snmp}
exit "$status"
