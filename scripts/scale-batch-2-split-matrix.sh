#!/usr/bin/env bash
set -uo pipefail
run(){
 local p=$1 n=$2 burst=$3 label=$4 remote=$5
 local out="docs/scale-batch-2-artifacts/$label.log" ready=0
 for attempt in {1..36};do
  if python3 scripts/scale-quiet.py > .dev/scale-batch-2/settling.json;then ready=1;break;fi
  echo "SETTLING publishers=$p n=$n attempt=$attempt";sleep 5
 done
 if [[ $ready != 1 ]];then echo QUIET_UNAVAILABLE;return 3;fi
 ./scripts/scale-evidence.sh "$out" env N="$n" PUBLISHERS="$p" REMOTE_PUBLISHERS="$remote" BURST="$burst" PROBE_QUIET_MEET=1 PROBE_WORKER_RSS_KIB=524288 PROBE_DEADLINE_SECONDS=600 python3 scripts/scale-admission.py ./scripts/scale-native-row.sh
 local status=$?
 echo "ROW_DONE publishers=$p remotePublishers=$remote n=$n burst=$burst exit=$status artifact=$out"
 if rg -q '^PRESSURE_STOP|^COMPETING_MEET_STOP|^WORKER_RSS_STOP|^RuntimeError: Admission probe exceeded pressure' "$out";then echo UNSAFE_PROFILE_STOP;return 3;fi
 if [[ $status != 0 && $status != 2 ]];then echo SETUP_FAILURE_STOP;return 3;fi
 return 0
}
for n in 100 250 500 1000;do run 3 "$n" 20 "grid-split-v2-p3-n$n" 1 || exit 3;done
run 1 1000 100 storm-final-p1-n1000-b100 0 || exit 3
