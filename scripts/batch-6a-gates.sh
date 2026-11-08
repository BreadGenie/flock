#!/usr/bin/env bash
# Every command runs sequentially on one committed revision; preserve all failures.
set -uo pipefail
cd "$(dirname "$0")/.."
attempt=${1:?attempt number 1 through 5}
[[ "$attempt" =~ ^[1-5]$ ]] || exit 1
# The user-requested resize interrupted attempt 1. Count completed sequences,
# rather than spending an attempt on a reboot that terminated the test runner.
python3 - <<'PYLIMIT'
from pathlib import Path
import json,sys
completed=0
for p in Path('docs/batch-6a-artifacts').glob('gate-attempt-*/results.json'):
    rows=json.loads(p.read_text())['commands']
    completed+=bool(rows) and all('EXIT' in r.get('meta',{}) for r in rows)
# The continuation explicitly authorizes two additional completed sequences.
# Attempts 2 and 3 are retained failures; attempts 4 and 5 are the new allowance.
if completed>=4:
    sys.exit('Refusing a fifth completed full gate: continuation allowance exhausted')
PYLIMIT
[[ $? == 0 ]] || exit 1
out=docs/batch-6a-artifacts/gate-attempt-$attempt
[[ ! -e "$out" ]] || exit 1
mkdir -p "$out"
sha=$(git rev-parse HEAD)
status=0
run(){
 [[ $(git rev-parse HEAD) == "$sha" ]] && git diff --exit-code --quiet && git diff --cached --exit-code --quiet || exit 1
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
