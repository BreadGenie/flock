#!/usr/bin/env bash
# Stop at the first failure; every gate runs sequentially on one committed tree.
set -euo pipefail
cd "$(dirname "$0")/.."
head=$(git rev-parse HEAD)
run(){
 [[ $(git rev-parse HEAD) == "$head" ]]
 ./scripts/scale-evidence.sh "docs/scale-batch-3-artifacts/fixups/gate-$1.log" "${@:2}"
 printf 'GATE %s EXIT=0 SHA=%s\n' "$1" "$head"
}
run control ./scripts/control-bench.sh test
run build yarn build
run packages yarn test:packages
run node-1 yarn test
run node-2 yarn test
run node-3 yarn test
run browser env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_AUTHORITY_FAULT=1 JETBRIDGE_CENTRAL_LIVE=1 yarn test:browser
run firefox-1 ./scripts/firefox-faults.sh
run firefox-2 ./scripts/firefox-faults.sh
