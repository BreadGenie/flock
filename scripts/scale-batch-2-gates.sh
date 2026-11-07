#!/usr/bin/env bash
# Run only after the authorized measurement work, in the requested order.
set -uo pipefail
result=0
run(){ ./scripts/scale-evidence.sh "docs/scale-batch-2-artifacts/gate-$1.log" "${@:2}" || result=1; }
run control ./scripts/control-bench.sh test
run build yarn build
run packages yarn test:packages
# Pick up the built implementation in the owned local dev gateway for browser gates.
run restart python3 scripts/scale-restart-gateway.py
run node yarn test
run browser env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_AUTHORITY_FAULT=1 JETBRIDGE_CENTRAL_LIVE=1 yarn test:browser
run firefox ./scripts/firefox-faults.sh
exit "$result"
