#!/usr/bin/env bash
set -uo pipefail
for n in 100 250 500 1000;do
 ./scripts/scale-evidence.sh "docs/scale-batch-3-artifacts/${BATCH3_PREFIX:-}grid-p3-n$n.log" env N="$n" PUBLISHERS=3 REMOTE_PUBLISHERS=1 BURST=20 PROBE_QUIET_MEET=1 PROBE_WORKER_RSS_KIB=524288 PROBE_DEADLINE_SECONDS=600 python3 scripts/scale-admission.py ./scripts/scale-native-row.sh
 status=$?
 printf 'BATCH3_ROW n=%s exit=%s\n' "$n" "$status"
 if [[ $status != 0 && $status != 2 ]];then exit "$status";fi
 # Pressure must settle naturally before the next owned load starts.
 for attempt in {1..36};do python3 scripts/scale-quiet.py > .dev/batch3-settling.json && break;sleep 5;done
 done
