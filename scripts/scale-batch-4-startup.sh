#!/usr/bin/env bash
set -euo pipefail
profile=${1:?before or after}
[[ $profile == before || $profile == after ]]
for load in 0 1; do
 for publishers in ${STARTUP_COUNTS:-2 3 4 10}; do
  out="docs/scale-batch-4-artifacts/latency-$profile-p$publishers-load$load"
  if [[ -f "$out.log" ]] && rg -q '^EXIT=0$' "$out.log";then continue;fi
  quiet=0
  for attempt in {1..12}; do
   if ./scripts/scale-evidence.sh "$out-quiet-$attempt.log" python3 scripts/scale-quiet.py;then quiet=1;break;fi
   sleep 5
  done
  [[ $quiet == 1 ]]
  ./scripts/scale-evidence.sh "$out.log" env PUBLISHERS="$publishers" SAMPLES=10 STARTUP_LOAD="$load" PROBE_QUIET_MEET=1 PROBE_WORKER_RSS_KIB=524288 PROBE_DEADLINE_SECONDS=120 python3 scripts/scale-admission.py node_modules/.bin/tsx tests/load/startup-latency.ts
 done
done
