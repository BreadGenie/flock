#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")/.."
root=docs/scale-batch-5-artifacts
prefix=${GRID_PREFIX:-grid}
[[ "$prefix" =~ ^[a-zA-Z0-9-]+$ ]] || exit 1
sha=$(git rev-parse HEAD)
quiet(){
 local tag=$1
 for attempt in {1..24};do
  ./scripts/scale-evidence.sh "$root/quiet-$prefix-$tag-$attempt.log" python3 scripts/scale-quiet.py
  local status=$?
  [[ $status != 0 ]] || return 0
  sleep 5
 done
 return 1
}
for cell in ${GRID_CELLS:-1:250 1:500 1:1000 2:250 2:500 2:1000 4:250 4:500 4:1000};do
 workers=${cell%:*};receivers=${cell#*:}
 [[ "$workers" =~ ^(1|2|4)$ && "$receivers" =~ ^(250|500|1000)$ ]] || exit 1
  [[ $(git rev-parse HEAD) == "$sha" ]] || exit 1
  log="$root/$prefix-w$workers-p3-n$receivers.log"
  [[ ! -e "$log" && ! -e "$log.gz" ]] || { echo "Refusing to overwrite $log";exit 1; }
  quiet "w$workers-n$receivers" || exit 1
  ./scripts/scale-evidence.sh "$log" env JETBRIDGE_WORKERS="$workers" N="$receivers" PUBLISHERS=3 REMOTE_PUBLISHERS=1 LOCAL_PUBLISHERS=2 BURST=20 PROBE_QUIET_MEET=1 PROBE_WORKER_RSS_KIB=524288 PROBE_DEADLINE_SECONDS=600 PROBE_REMOTE_CLEANUP=1 PROBE_WORKER_HEALTH_URL=http://127.0.0.1:7899/health python3 scripts/scale-admission.py ./scripts/scale-batch-5-row.sh
  status=$?
  printf 'GRID_ROW workers=%s receivers=%s exit=%s sha=%s artifact=%s\n' "$workers" "$receivers" "$status" "$sha" "$log.gz"
  controlled=0
  if rg -q '^RuntimeError: Admission probe exceeded pressure/deadline budget|^RuntimeError: Native worker exceeded regression RSS budget|^PUBLISHER_STARTUP_PRESSURE_STOP|^PRESSURE_STOP' "$log";then controlled=1;fi
  gzip -n "$log"
  [[ $status == 0 || $status == 2 || $controlled == 1 ]] || exit "$status"
done
