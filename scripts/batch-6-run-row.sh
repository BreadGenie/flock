#!/usr/bin/env bash
set -euo pipefail
prefix=${1:?};n=${2:?};pubs=${3:?}
[[ "$prefix" =~ ^[a-zA-Z0-9-]+$ ]]
for i in {1..90};do
 if python3 scripts/scale-quiet.py > .dev/scale-batch-6/quiet-row.json;then break;fi
 sleep 2
done
./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/$prefix-quiet.log" python3 scripts/scale-quiet.py
./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/$prefix.log" env TOTAL="$n" PUBLISHERS="$pubs" PROBE_WORKER_HEALTH_URL=http://103.48.90.155:7898/health PROBE_DEADLINE_SECONDS=600 python3 scripts/scale-admission.py node tests/load/batch-6-row.mjs
