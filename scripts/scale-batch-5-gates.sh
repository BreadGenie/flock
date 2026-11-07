#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
attempt=${1:?attempt number (1 or 2)}
[[ "$attempt" == 1 || "$attempt" == 2 ]]
out=docs/scale-batch-5-artifacts/gate-attempt-$attempt
[[ ! -e "$out" ]] || { echo 'Refusing to overwrite gate evidence'; exit 1; }
mkdir -p "$out"
sha=$(git rev-parse HEAD)
trap 'status=$?; python3 scripts/scale-batch-5-gate-report.py "$out"; exit "$status"' EXIT
run(){
 [[ $(git rev-parse HEAD) == "$sha" ]]
 git diff --exit-code --quiet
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
run crash env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_RECOVERY_CRASH=1 yarn test:browser tests/browser/recovery-crash.spec.ts
