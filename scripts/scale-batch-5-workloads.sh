#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")/.."
root=docs/scale-batch-5-artifacts
sha=$(git rev-parse HEAD)
quiet(){
 for attempt in {1..24};do
  ./scripts/scale-evidence.sh "$root/quiet-workload-$1-$attempt.log" python3 scripts/scale-quiet.py
  status=$?
  [[ $status != 0 ]] || return 0
  sleep 5
 done
 return 1
}
for profile in decision0009 sparse-microphones;do
 if [[ "$profile" == decision0009 ]];then publishers=49;receivers=951;else publishers=1000;receivers=1;fi
 for workers in 1 2 4;do
  [[ $(git rev-parse HEAD) == "$sha" ]] || exit 1
  log="$root/workload-$profile-w$workers.log"
  [[ ! -e "$log" && ! -e "$log.gz" ]] || exit 1
  quiet "$profile-w$workers" || exit 1
  ./scripts/scale-evidence.sh "$log" env JETBRIDGE_WORKERS="$workers" WORKLOAD_PROFILE="$profile" N="$receivers" PUBLISHERS="$publishers" REMOTE_PUBLISHERS="$publishers" LOCAL_PUBLISHERS=0 BURST=20 PROBE_QUIET_MEET=1 PROBE_WORKER_RSS_KIB=524288 PROBE_DEADLINE_SECONDS=600 PROBE_REMOTE_CLEANUP=1 PROBE_WORKER_HEALTH_URL=http://127.0.0.1:7899/health python3 scripts/scale-admission.py ./scripts/scale-batch-5-row.sh
  status=$?
  printf 'WORKLOAD_ROW profile=%s workers=%s exit=%s sha=%s artifact=%s\n' "$profile" "$workers" "$status" "$sha" "$log.gz"
  controlled=0
  if rg -q '^RuntimeError: Admission probe exceeded pressure/deadline budget|^RuntimeError: Native worker exceeded regression RSS budget|^PUBLISHER_STARTUP_PRESSURE_STOP|^PRESSURE_STOP|^PUBLISHER_CONTAINER_STOP' "$log";then controlled=1;fi
  gzip -n "$log"
  [[ $status == 0 || $status == 2 || $controlled == 1 ]] || exit "$status"
 done
done
