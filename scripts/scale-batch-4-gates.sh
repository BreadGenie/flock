#!/usr/bin/env bash
set -euo pipefail
out=docs/scale-batch-4-artifacts/gate-attempt-${1:?attempt number}
mkdir -p "$out"
sha=$(git rev-parse HEAD)
run(){
 [[ $(git rev-parse HEAD) == "$sha" ]]
 ./scripts/scale-evidence.sh "$out/$1.log" "${@:2}"
}
run control ./scripts/control-bench.sh test
run build yarn build
run packages yarn test:packages
run node-1 yarn test
run node-2 yarn test
run chromium-1 env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_AUTHORITY_FAULT=1 JETBRIDGE_CENTRAL_LIVE=1 yarn test:browser
run chromium-2 env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_AUTHORITY_FAULT=1 JETBRIDGE_CENTRAL_LIVE=1 yarn test:browser
run firefox-1 ./scripts/firefox-faults.sh
run firefox-2 ./scripts/firefox-faults.sh
