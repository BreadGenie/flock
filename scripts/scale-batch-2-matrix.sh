#!/usr/bin/env bash
# Remaining rows after the fixed 500/1000 one-publisher runs. Every row rechecks quiet.
set -uo pipefail
run(){
 local p=$1 n=$2 burst=$3 label=$4
 local out="docs/scale-batch-2-artifacts/$label.log"
 # Allow our previous row's cleanup/control traffic to settle. The row itself
 # repeats and records the complete quiet check immediately before starting.
 local ready=0
 for attempt in {1..36};do
  if python3 scripts/scale-quiet.py > .dev/scale-batch-2/settling.json;then ready=1;break;fi
  echo "SETTLING publishers=$p n=$n attempt=$attempt"
  sleep 5
 done
 if [[ $ready != 1 ]];then echo "QUIET_UNAVAILABLE publishers=$p n=$n";return 3;fi
 ./scripts/scale-evidence.sh "$out" env N="$n" PUBLISHERS="$p" BURST="$burst" PROBE_QUIET_MEET=1 PROBE_WORKER_RSS_KIB=524288 PROBE_DEADLINE_SECONDS=600 python3 scripts/scale-admission.py ./scripts/scale-native-row.sh
 local status=$?
 echo "ROW_DONE publishers=$p n=$n burst=$burst exit=$status artifact=$out"
 if rg -q '^PRESSURE_STOP|^COMPETING_MEET_STOP|^WORKER_RSS_STOP|^RuntimeError: Admission probe exceeded pressure' "$out";then echo UNSAFE_PROFILE_STOP;return 3;fi
 return 0 # Quality failures remain in the row; they do not erase the next observation.
}
run 1 100 20 grid-final-p1-n100 || exit 3
run 1 250 20 grid-final-p1-n250 || exit 3
run 1 500 20 grid-final-p1-n500 || exit 3
run 1 1000 20 grid-final-p1-n1000 || exit 3
for n in 100 250 500 1000;do run 3 "$n" 20 "grid-final-p3-n$n" || exit 3;done
run 1 1000 100 storm-p1-n1000-b100 || exit 3
