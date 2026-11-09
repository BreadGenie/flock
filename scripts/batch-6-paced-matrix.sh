#!/usr/bin/env bash
set -uo pipefail
ssh_args=(-F /dev/null -i "$HOME/.ssh/runway-experiments-20261010" -o IdentitiesOnly=yes -o BatchMode=yes root@103.48.90.155)
work=$(cat .dev/scale-batch-6/remote-work)
[[ "$work" == /tmp/jetbridge-batch6.* ]] || exit 1
for n in ${BATCH6_COUNTS:-250 500 750 1000};do
 prefix="docs/scale-batch-6-artifacts/paced-n$n"
 [[ ! -e "$prefix.log" ]] || exit 1
 ./scripts/scale-evidence.sh "$prefix-stop.log" ssh "${ssh_args[@]}" docker exec -i jetbridge-batch6-stack /work/python/bin/python3.14 - < scripts/batch-6-media-stop.py || exit 1
 ./scripts/scale-evidence.sh "$prefix-previous-host-copy.log" scp -F /dev/null -i "$HOME/.ssh/runway-experiments-20261010" -o IdentitiesOnly=yes "root@103.48.90.155:$work/logs/host.log" "$prefix-previous-host.log" || exit 1
 ./scripts/scale-evidence.sh "$prefix-start.log" ssh "${ssh_args[@]}" bash -s -- "$work" < scripts/batch-6-media-start.sh || exit 1
 for i in {1..90};do python3 scripts/scale-quiet.py > .dev/scale-batch-6/quiet-paced-matrix.json && break;sleep 2;done
 ./scripts/scale-evidence.sh "$prefix-quiet.log" python3 scripts/scale-quiet.py || exit 3
 ./scripts/scale-evidence.sh "$prefix.log" env TOTAL="$n" PUBLISHERS=49 BURST=20 SWITCH=1 PROBE_DEADLINE_SECONDS=900 PROBE_WORKER_HEALTH_URL=http://103.48.90.155:7898/health python3 scripts/scale-admission.py node tests/load/batch-6-native-row.mjs
 status=$?
 printf 'PACED_MATRIX target=%s exit=%s sha=%s\n' "$n" "$status" "$(git rev-parse HEAD)"
 ./scripts/scale-evidence.sh "$prefix-after.log" curl --max-time 15 -fsS http://103.48.90.155:7898/health
 if rg -q 'admissionProbeStop' "$prefix.log";then echo GENERATOR_GUARD_STOP_ESCALATION;exit 3;fi
 [[ $status == 0 || $status == 2 ]] || exit "$status"
done
