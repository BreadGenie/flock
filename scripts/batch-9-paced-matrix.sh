#!/usr/bin/env bash
set -uo pipefail
ssh_args=(-F /dev/null -i "$HOME/.ssh/runway-experiments-20261010" -o IdentitiesOnly=yes -o BatchMode=yes root@103.48.90.155)
work=$(cat .dev/scale-batch-9/remote-work)
[[ "$work" == /tmp/jetbridge-batch9.* ]] || exit 1
for n in ${BATCH9_COUNTS:-250 500 750 1000};do
 prefix="docs/scale-batch-9-artifacts/paced-n$n"
 [[ ! -e "$prefix.log" ]] || exit 1
 ./scripts/scale-evidence.sh "$prefix-stop.log" ssh "${ssh_args[@]}" docker exec -i jetbridge-batch9-stack /work/python/bin/python3.14 - < scripts/batch-9-media-stop.py || exit 1
 ./scripts/scale-evidence.sh "$prefix-previous-host-copy.log" scp -F /dev/null -i "$HOME/.ssh/runway-experiments-20261010" -o IdentitiesOnly=yes "root@103.48.90.155:$work/logs/host.log" "$prefix-previous-host.log" || exit 1
 ./scripts/scale-evidence.sh "$prefix-start.log" ssh "${ssh_args[@]}" bash -s -- "$work" < scripts/batch-9-media-start.sh || exit 1
 for i in {1..90};do python3 scripts/scale-quiet.py > .dev/scale-batch-9/quiet-paced-matrix.json && break;sleep 2;done
 ./scripts/scale-evidence.sh "$prefix-quiet.log" python3 scripts/scale-quiet.py || exit 3
 ./scripts/scale-evidence.sh "$prefix.log" env TOTAL="$n" PUBLISHERS=49 BURST=20 SWITCH=1 PROBE_DEADLINE_SECONDS=900 PROBE_WORKER_HEALTH_URL=http://103.48.90.155:7898/health python3 scripts/scale-admission.py node tests/load/batch-9-native-row.mjs
 status=$?
 printf 'PACED_MATRIX target=%s exit=%s sha=%s\n' "$n" "$status" "$(git rev-parse HEAD)"
 ./scripts/scale-evidence.sh "$prefix-after.log" curl --max-time 15 -fsS http://103.48.90.155:7898/health
 if grep -q 'admissionProbeStop' "$prefix.log";then echo GENERATOR_GUARD_STOP_ESCALATION;exit 3;fi
 [[ $status == 0 || $status == 2 ]] || exit "$status"
done
# Admission-only 1000-person simultaneous storm against a fresh remote room.
if [[ "${BATCH9_STORM:-0}" == 1 ]];then
prefix="docs/scale-batch-9-artifacts/storm-n1000"
./scripts/scale-evidence.sh "$prefix.log" env N=1000 REMOTE_URL=http://103.48.90.155:7898 node_modules/.bin/tsx tests/load/batch-9-remote-storm.ts
printf 'REMOTE_STORM exit=%s sha=%s\n' "$?" "$(git rev-parse HEAD)"
fi
