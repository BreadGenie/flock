#!/usr/bin/env bash
set -euo pipefail
for direction in forward reverse;do
 for rate in 100 500 1000 2000;do
  for i in {1..30};do python3 scripts/scale-quiet.py > .dev/scale-batch-6/quiet-net.json && break;sleep 2;done
  ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/net2-quiet-$direction-$rate.log" python3 scripts/scale-quiet.py
  args=();[[ $direction == forward ]] || args+=(-reverse)
  ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/net2-udp-$direction-$rate.log" env PROBE_DEADLINE_SECONDS=30 python3 scripts/scale-admission.py .dev/scale-batch-6/throughput -connect 103.48.90.155:17900 -mbps "$rate" -seconds 5 -streams 8 "${args[@]}"
 done
done
