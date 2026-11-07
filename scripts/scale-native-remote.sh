#!/usr/bin/env bash
# Binary built locally using the pinned Go toolchain. No remote toolchain/host installs.
set -euo pipefail
hostname
printf 'SOURCE_SHA=%s N=%s BURST=%s ROOM=%s\n' "$SOURCE_SHA" "$N" "$BURST" "$ROOM"
work=$(mktemp -d /tmp/jetbridge-batch2.XXXXXX)
cleanup(){ status=$?;trap - EXIT;[[ -z ${monitor:-} ]] || kill "$monitor" 2>/dev/null || true;[[ -z ${client:-} ]] || kill "$client" 2>/dev/null || true;wait || true;rm -rf "$work";sysctl net.core.rmem_max net.core.wmem_max;docker ps -a --no-trunc;docker images -q | wc -l;ls /tmp;printf 'REMOTE_EXIT=%s\n' "$status";exit "$status"; }
trap cleanup EXIT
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
  echo GENERATOR_RESOURCE
  cat /proc/pressure/{cpu,memory};cat /proc/"$client"/{stat,status} 2>/dev/null || true
  cat /proc/net/udp
  cat /proc/net/dev
  if ! python3 -c 'from pathlib import Path; import sys; p=lambda k:float(Path("/proc/pressure/"+k).read_text().split("avg10=")[1].split()[0]);sys.exit(p("cpu")>50 or p("memory")>0.1)';then echo PRESSURE_STOP;kill "$client";exit 3;fi
  sleep 1
 done
) & monitor=$!
set +e
wait "$client";status=$?
set -e
cat /proc/net/{dev,snmp}
exit "$status"
