#!/usr/bin/env bash
# Every command runs sequentially on one committed revision; preserve all failures.
set -uo pipefail
cd "$(dirname "$0")/.."
attempt=${1:?attempt number 1 or 2}
[[ "$attempt" == 1 || "$attempt" == 2 ]] || exit 1
out=docs/batch-6a-artifacts/gate-attempt-$attempt
[[ ! -e "$out" ]] || exit 1
mkdir -p "$out"
sha=$(git rev-parse HEAD)
status=0
run(){
 [[ $(git rev-parse HEAD) == "$sha" ]] && git diff --exit-code --quiet || exit 1
 ./scripts/scale-evidence.sh "$out/$1.log" "${@:2}" || status=1
 python3 scripts/scale-batch-5-gate-report.py "$out"
}
run control ./scripts/control-bench.sh test
run build yarn build
run packages yarn test:packages
# Packing changes local tarball integrity only; restore fixture lockfiles.
git restore examples/react-meeting/package-lock.json examples/vue-meeting/package-lock.json examples/two-person/package-lock.json
run node-1 yarn test
run node-2 yarn test
run chromium-1 env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_AUTHORITY_FAULT=1 JETBRIDGE_CENTRAL_LIVE=1 yarn test:browser
run chromium-2 env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_AUTHORITY_FAULT=1 JETBRIDGE_CENTRAL_LIVE=1 yarn test:browser
run firefox-1 ./scripts/firefox-faults.sh
run firefox-2 ./scripts/firefox-faults.sh
run crash env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_RECOVERY_CRASH=1 yarn test:browser tests/browser/recovery-crash.spec.ts
exit "$status"
