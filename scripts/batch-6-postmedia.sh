#!/usr/bin/env bash
# Sequential baseline correction and SDK admission experiments; no cleanup here.
set -uo pipefail
ssh_args=(-F /dev/null -i "$HOME/.ssh/runway-experiments-20261010" -o IdentitiesOnly=yes -o BatchMode=yes root@103.48.90.155)
work=$(cat .dev/scale-batch-6/remote-work)
quiet(){
 for i in {1..90};do python3 scripts/scale-quiet.py > .dev/scale-batch-6/postmedia-quiet.json && break;sleep 2;done
 ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/$1-quiet.log" python3 scripts/scale-quiet.py
}
stop(){ ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/$1-stop.log" ssh "${ssh_args[@]}" docker exec -i jetbridge-batch6-stack /work/python/bin/python3.14 - < scripts/batch-6-media-stop.py; }
start(){ ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/$1-start.log" ssh "${ssh_args[@]}" bash -s -- "$work" < scripts/batch-6-media-start.sh; }
copyhost(){ ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/$1-host-copy.log" scp -F /dev/null -i "$HOME/.ssh/runway-experiments-20261010" -o IdentitiesOnly=yes "root@103.48.90.155:$work/logs/host.log" "docs/scale-batch-6-artifacts/$1-host.log"; }
stop matrix-final || exit 1
copyhost matrix-final || exit 1
start capacity-control || exit 1
quiet capacity-control || exit 3
./scripts/scale-evidence.sh docs/scale-batch-6-artifacts/capacity-control.log env TOTAL=75 PUBLISHERS=49 BURST=20 HOLD=12s SAMPLE_COUNT=3 SWITCH=0 PROBE_DEADLINE_SECONDS=180 PROBE_WORKER_HEALTH_URL=http://103.48.90.155:7898/health python3 scripts/scale-admission.py node tests/load/batch-6-native-row.mjs
control_status=$?;printf 'CAPACITY_CONTROL exit=%s\n' "$control_status"
stop capacity-control || exit 1
copyhost capacity-control || exit 1
[[ $control_status == 0 || $control_status == 2 ]] || exit "$control_status"
./scripts/scale-evidence.sh docs/scale-batch-6-artifacts/throughput-final-build.log ./scripts/build-scale-throughput.sh || exit 1
./scripts/scale-evidence.sh docs/scale-batch-6-artifacts/throughput-final-copy.log scp -F /dev/null -i "$HOME/.ssh/runway-experiments-20261010" -o IdentitiesOnly=yes .dev/scale-batch-6/throughput "root@103.48.90.155:$work/throughput-final" || exit 1
./scripts/scale-evidence.sh docs/scale-batch-6-artifacts/throughput-final-start.log ssh "${ssh_args[@]}" bash -s -- "$work" <<'REMOTE'
set -euo pipefail
work=$1
[[ "$work" == /tmp/jetbridge-batch6.* ]]
hostname
docker stop jetbridge-batch6-throughput
docker rm jetbridge-batch6-throughput
mv "$work/throughput-final" "$work/throughput"
sha256sum "$work/throughput"
docker run -d --name jetbridge-batch6-throughput --network host --memory 512m --cpus 4 -v "$work:/work:ro" ubuntu@sha256:6a06111c3b0a8600feadb270aec771dc239bf407b25625f93f44ab00e11f4d3c /work/throughput -listen 0.0.0.0:17900
REMOTE
[[ $? == 0 ]] || exit 1
for direction in forward reverse;do
 quiet "tcp-corrected-$direction" || exit 3
 reverse=();[[ $direction != reverse ]] || reverse=(-reverse)
 ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/tcp-corrected-$direction.log" env PROBE_DEADLINE_SECONDS=45 python3 scripts/scale-admission.py .dev/scale-batch-6/throughput -connect 103.48.90.155:17900 -protocol tcp -seconds 5 -streams 8 "${reverse[@]}" || exit 1
done
for direction in forward reverse;do
 for rate in 500 1000 2000;do
  label="smooth-$direction-$rate";quiet "$label" || exit 3
  reverse=();[[ $direction != reverse ]] || reverse=(-reverse)
  ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/$label.log" env PROBE_DEADLINE_SECONDS=45 python3 scripts/scale-admission.py .dev/scale-batch-6/throughput -connect 103.48.90.155:17900 -protocol udp -smooth -seconds 5 -streams 8 -mbps "$rate" "${reverse[@]}" || exit 1
 done
done
for mode in preissued fresh;do
 start "storm-$mode" || exit 1
 quiet "storm-$mode" || exit 3
 ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/storm-$mode.log" env STORM_BASE=http://103.48.90.155:7898 ROOM="batch6-storm-$mode-$(date +%s)" N=1000 STORM_MODE="$mode" PROBE_DEADLINE_SECONDS=900 PROBE_WORKER_HEALTH_URL=http://103.48.90.155:7898/health python3 scripts/scale-admission.py node --import tsx tests/load/batch-6-storm.ts
 status=$?;printf 'STORM_RESULT mode=%s exit=%s\n' "$mode" "$status"
 ./scripts/scale-evidence.sh "docs/scale-batch-6-artifacts/storm-$mode-after.log" curl --max-time 15 -fsS http://103.48.90.155:7898/health
 stop "storm-$mode" || exit 1
 copyhost "storm-$mode" || exit 1
 [[ $status == 0 || $status == 2 ]] || exit "$status"
done
