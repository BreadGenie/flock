#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
./scripts/control-bench.sh start
unit="jetbridge-control-$(printf '%s' "$PWD" | sha256sum | cut -c1-12)"
for name in mariadb redis control; do
 pid=$(cat ".dev/control-bench/$name.pid")
 if ! rg -q "$unit" "/proc/$pid/cgroup"; then
  echo "$name is outside the independent control service: PID $pid"
  exit 1
 fi
 echo "$name independent service PID $pid"
done
curl -fsS --max-time 5 -H 'Host: central.jetbridge.localhost' http://127.0.0.1:8021/api/method/ping
