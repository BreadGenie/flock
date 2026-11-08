#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")/.."
status=0
for load in 0 1; do
 for publishers in 2 3 4 10; do
  ./scripts/check-stack.sh || exit 1
  ./scripts/scale-evidence.sh "docs/batch-6b-artifacts/startup-p${publishers}-load${load}.log" env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 PUBLISHERS="$publishers" SAMPLES=10 STARTUP_LOAD="$load" PROBE_QUIET_MEET=1 PROBE_WORKER_RSS_KIB=524288 PROBE_DEADLINE_SECONDS=120 python3 scripts/scale-admission.py node_modules/.bin/tsx tests/load/startup-latency.ts || status=1
 done
done
exit "$status"
