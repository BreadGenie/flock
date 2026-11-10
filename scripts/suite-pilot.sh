#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
unit=jetbridge-suite-local-pilot
case "${1:-status}" in
  start)
    [[ -f .dev/suite-pilot/state.json ]] || { echo 'Run .dev/control-bench/env/bin/python scripts/setup-suite-pilot.py first'; exit 1; }
    if systemctl --user is-active --quiet "$unit"; then echo 'Local pilot already running'; exit 0; fi
    # Bind probes fail before starting any new process if a port is in use.
    python3 - <<'PY'
import socket
held=[]
for ip,port,kind in [('127.0.0.1',18082,socket.SOCK_STREAM),('127.0.0.1',18083,socket.SOCK_STREAM),('127.0.0.1',18084,socket.SOCK_STREAM),('172.16.0.2',50576,socket.SOCK_DGRAM),('172.16.0.2',13479,socket.SOCK_STREAM),('172.16.0.2',13479,socket.SOCK_DGRAM)]:
    s=socket.socket(socket.AF_INET,kind);s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);s.bind((ip,port));held.append(s)
PY
    systemd-run --user --quiet --collect --unit="$unit" --working-directory="$PWD" \
      --property=KillMode=mixed --property=TimeoutStopSec=20s \
      env "PATH=$PATH" "$PWD/node_modules/.bin/tsx" "$PWD/scripts/suite-pilot-runtime.ts"
    ;;
  stop) systemctl --user stop "$unit" ;;
  status) systemctl --user is-active "$unit"; python3 -c 'import json; print(json.load(open(".dev/suite-pilot/state.json"))["url"])' ;;
  *) echo 'Usage: suite-pilot.sh start|stop|status'; exit 2 ;;
esac
