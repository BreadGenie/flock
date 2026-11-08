#!/usr/bin/env bash
# Exercise migration from the legacy public start path without altering data.
set -euo pipefail
cd "$(dirname "$0")/.."
./scripts/control-bench.sh stop
env JETBRIDGE_CONTROL_SERVICE=1 ./scripts/control-bench.sh start
for name in mariadb redis control; do
 pid=$(cat ".dev/control-bench/$name.pid")
 echo "LEGACY $name PID $pid"
 cat "/proc/$pid/cgroup"
done
./scripts/control-bench.sh start
./scripts/batch-6b-control-custody.sh
