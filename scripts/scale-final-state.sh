#!/usr/bin/env bash
set -euo pipefail
./scripts/dev.sh status
./scripts/central-local.sh status
curl -fsS http://127.0.0.1:7880/health
curl -fsS -H 'Host: central.jetbridge.localhost' http://127.0.0.1:8021/api/method/ping
if ss -lntup | rg ':(7892|7893|7898|7899|50109)\b';then exit 1;fi
printf '\nNO_OWNED_PROBE_LISTENERS\n'
test ! -e .dev/firefox-fault-pulse.sock
sha256sum scripts/mediasoup-release.json node_modules/mediasoup/worker/out/Release/mediasoup-worker .dev/scale-batch-2/receivers
git branch --show-current
git rev-parse HEAD
cat /proc/pressure/cpu /proc/pressure/memory
free -m
ssh -F /dev/null -i ~/.ssh/runway-experiments-20261010 -o IdentitiesOnly=yes root@103.48.90.155 'set -e
hostname
sysctl net.core.rmem_max net.core.wmem_max
ulimit -Sn
docker ps -a --no-trunc
docker images -q | wc -l
ls /tmp
if ss -lntp | grep 17898;then exit 1;fi
if pgrep -af "^/tmp/jetbridge-batch2[.].*/receivers";then exit 1;fi
printf "NO_OWNED_REMOTE_PROCESSES_OR_LISTENERS\n"'
