#!/usr/bin/env bash
set -euo pipefail
profile=${1:?before or after}
[[ $profile == before || $profile == after ]]
for load in 0 1; do
 for publishers in 2 3 4 10; do
  out="docs/scale-batch-4-artifacts/latency-$profile-p$publishers-load$load"
  ./scripts/scale-evidence.sh "$out-quiet.log" python3 scripts/scale-quiet.py
  ./scripts/scale-evidence.sh "$out.log" env PUBLISHERS="$publishers" SAMPLES=10 STARTUP_LOAD="$load" node_modules/.bin/tsx tests/load/startup-latency.ts
 done
done
