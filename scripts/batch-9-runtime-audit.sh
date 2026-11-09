#!/usr/bin/env bash
set -euo pipefail
hostname
docker inspect --format '{{.Id}} {{.Config.Hostname}}' jetbridge-batch9-stack
docker exec -i -w /home/t3code/projects/jetbridge jetbridge-batch9-stack bash -s <<'CONTAINER'
set -euo pipefail
export PATH=/work/bin:/usr/sbin:/usr/bin:/sbin:/bin
hostname
node --version
/work/python/bin/python3.14 --version
mariadbd --version
redis-server --version
sha256sum packages/server/src/index.ts packages/server/src/execution.ts packages/server/src/pipes.ts tests/load/batch-9-host.ts node_modules/mediasoup/worker/out/Release/mediasoup-worker
cat .dev/control-bench/sites/apps.txt
CONTAINER
