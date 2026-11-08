#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")/.."
attempt=${1:?attempt 1 through 4}
[[ "$attempt" =~ ^[1-4]$ ]] || exit 1
out=docs/batch-6b-artifacts/gate-attempt-$attempt
[[ ! -e "$out" ]] || { echo 'Attempt already exists'; exit 1; }
mkdir -p "$out"
sha=$(git rev-parse HEAD)
status=0
run(){
 [[ $(git rev-parse HEAD) == "$sha" ]] && git diff --exit-code --quiet && git diff --cached --exit-code --quiet || exit 1
 ./scripts/scale-evidence.sh "$out/$1.log" "${@:2}" || status=1
}
browser(){
 ./scripts/scale-evidence.sh "$out/$1-health.log" ./scripts/check-stack.sh || { status=1; return; }
 run "$@"
}
run control ./scripts/control-bench.sh test
run build yarn build
run packages yarn test:packages
# Tarball integrity changes are local build outputs, never source changes.
git restore examples/react-meeting/package-lock.json examples/vue-meeting/package-lock.json examples/two-person/package-lock.json
run node-1 yarn test
run node-2 yarn test
run node-3 yarn test
browser chromium-1 env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_AUTHORITY_FAULT=1 JETBRIDGE_CENTRAL_LIVE=1 yarn test:browser
browser chromium-2 env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_AUTHORITY_FAULT=1 JETBRIDGE_CENTRAL_LIVE=1 yarn test:browser
browser firefox-1 ./scripts/firefox-faults.sh
browser firefox-2 ./scripts/firefox-faults.sh
browser crash env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_RECOVERY_CRASH=1 yarn test:browser tests/browser/recovery-crash.spec.ts
exit "$status"
