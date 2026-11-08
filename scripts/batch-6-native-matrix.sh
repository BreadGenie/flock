#!/usr/bin/env bash
set -uo pipefail
prefix=${1:-native}
[[ "$prefix" =~ ^[a-zA-Z0-9-]+$ ]] || exit 1
for n in ${BATCH6_COUNTS:-250 500 750 1000};do
 log="docs/scale-batch-6-artifacts/$prefix-n$n.log"
 [[ ! -e "$log" ]] || { echo "Refusing to overwrite $log";exit 1; }
 for i in {1..90};do python3 scripts/scale-quiet.py > .dev/scale-batch-6/quiet-native-matrix.json && break;sleep 2;done
 ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/$prefix-n$n-quiet.log" python3 scripts/scale-quiet.py || exit 3
 ./scripts/scale-evidence.sh "$log" env TOTAL="$n" PUBLISHERS=49 SWITCH=1 PROBE_DEADLINE_SECONDS=900 PROBE_WORKER_HEALTH_URL=http://103.48.90.155:7898/health python3 scripts/scale-admission.py node tests/load/batch-6-native-row.mjs
 status=$?
 printf 'NATIVE_MATRIX target=%s exit=%s sha=%s\n' "$n" "$status" "$(git rev-parse HEAD)"
 ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/$prefix-n$n-after.log" curl -fsS http://103.48.90.155:7898/health
 if rg -q 'admissionProbeStop' "$log";then echo GENERATOR_GUARD_STOP_ESCALATION;exit 3;fi
 [[ $status == 0 || $status == 2 ]] || exit "$status"
 sleep 3
done
