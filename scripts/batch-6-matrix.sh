#!/usr/bin/env bash
set -uo pipefail
for n in 250 500 750 1000;do
 for i in {1..60};do
  python3 scripts/scale-quiet.py > .dev/scale-batch-6/quiet-matrix.json && break
  sleep 2
 done
 ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/full-n$n-quiet.log" python3 scripts/scale-quiet.py || exit 3
 ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/full-n$n.log" env TOTAL="$n" PUBLISHERS=49 PROBE_WORKER_HEALTH_URL=http://103.48.90.155:7898/health PROBE_DEADLINE_SECONDS=600 python3 scripts/scale-admission.py node tests/load/batch-6-row.mjs
 status=$?
 printf 'BATCH6_MATRIX total=%s exit=%s\n' "$n" "$status"
 # Preserve failed workload rows. Later rows are independent fresh-room attempts.
 ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/full-n$n-post-health.log" curl -fsS http://103.48.90.155:7898/health
 sleep 3
done
