#!/usr/bin/env bash
# Retry only setup-invalid rows; keep completed 500/1000 split observations.
set -uo pipefail
run(){
 local p=$1 n=$2 burst=$3 label=$4 remote=$5 ready=0
 for attempt in {1..36};do
  if python3 scripts/scale-quiet.py > .dev/scale-batch-2/settling.json;then ready=1;break;fi
  echo "SETTLING publishers=$p n=$n attempt=$attempt";sleep 5
 done
 [[ $ready == 1 ]] || return 3
 local out="docs/scale-batch-2-artifacts/$label.log"
 ./scripts/scale-evidence.sh "$out" env N="$n" PUBLISHERS="$p" REMOTE_PUBLISHERS="$remote" BURST="$burst" PROBE_QUIET_MEET=1 PROBE_WORKER_RSS_KIB=524288 PROBE_DEADLINE_SECONDS=600 python3 scripts/scale-admission.py ./scripts/scale-native-row.sh
 local status=$?
 echo "ROW_DONE publishers=$p remotePublishers=$remote n=$n burst=$burst exit=$status artifact=$out"
 if [[ $status != 0 && $status != 2 ]];then return 3;fi
 return 0
}
run 3 100 20 grid-split-v3-p3-n100 1 || exit 3
run 3 250 20 grid-split-v3-p3-n250 1 || exit 3
run 1 1000 100 storm-final-p1-n1000-b100 0 || exit 3
