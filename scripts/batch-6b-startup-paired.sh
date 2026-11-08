#!/usr/bin/env bash
# Fresh supervised pairs, retaining the original inadmissible matrix unchanged.
set -uo pipefail
cd "$(dirname "$0")/.."
status=0
for publishers in 2 3 4; do
 for load in 0 1; do
  out="docs/batch-6b-artifacts/startup-paired-p${publishers}-load${load}"
  quiet=0
  for attempt in {1..12}; do
   if ./scripts/scale-evidence.sh "$out-quiet-$attempt.log" python3 scripts/scale-quiet.py; then quiet=1;break;fi
   sleep 5
  done
  if [[ "$quiet" != 1 ]]; then echo "REFUSED p$publishers load$load: no quiet baseline";status=1;continue;fi
  ./scripts/check-stack.sh || exit 1
  ./scripts/scale-evidence.sh "$out.log" env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 PUBLISHERS="$publishers" SAMPLES=10 STARTUP_LOAD="$load" PROBE_QUIET_MEET=1 PROBE_WORKER_RSS_KIB=524288 PROBE_DEADLINE_SECONDS=120 python3 scripts/scale-admission.py node_modules/.bin/tsx tests/load/startup-latency.ts || status=1
 done
done
exit "$status"
