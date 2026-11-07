#!/usr/bin/env bash
set -uo pipefail
for protocol in tcp udp;do
 for direction in forward reverse;do
  rates=1000
  [[ $protocol == tcp ]] || rates='100 500 1000 2000 4000 8000'
  for rate in $rates;do
   ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/net-quiet-$protocol-$direction-$rate.log" python3 scripts/scale-quiet.py || exit 3
   args=();[[ $direction == forward ]] || args+=(-reverse)
   ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/net-$protocol-$direction-$rate.log" env PROBE_DEADLINE_SECONDS=40 python3 scripts/scale-admission.py .dev/scale-batch-6/throughput -connect 103.48.90.155:17900 -protocol "$protocol" -mbps "$rate" -seconds 10 -streams 8 "${args[@]}"
   status=$?
   [[ $status == 0 ]] || exit "$status"
  done
 done
done
