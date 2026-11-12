#!/usr/bin/env bash
# One complete attempt; retain every exit status, including failed steps.
set -uo pipefail
cd "$(dirname "$0")/.."
result=0
run() {
  local label="$1"; shift
  ./scripts/scale-evidence.sh "docs/group-calls-artifacts/gate-1-$label.log" "$@"
  local status=$?
  echo "$label EXIT=$status"
  [[ "$status" == 0 ]] || result=1
}
./scripts/central-local.sh status || ./scripts/central-local.sh start
run stack ./scripts/check-stack.sh
run control ./scripts/control-bench.sh test
run build yarn build
run packages yarn test:packages
run node-first yarn test
run node-second yarn test
run browser env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_AUTHORITY_FAULT=1 JETBRIDGE_CENTRAL_LIVE=1 yarn test:browser
run firefox ./scripts/firefox-faults.sh
run recovery env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_RECOVERY_CRASH=1 yarn test:browser tests/browser/recovery-crash.spec.ts
git checkout -- examples/*/package-lock.json
exit "$result"
