#!/usr/bin/env bash
# Deliberately sequential, retains failures without suppressing the remaining gates.
set -uo pipefail
result=0
run(){ ./scripts/scale-evidence.sh "docs/scale-batch-1-artifacts/gate-$1.log" "${@:2}" || result=1; }
run control ./scripts/control-bench.sh test
run build yarn build
run packages yarn test:packages
run restart python3 scripts/scale-restart-gateway.py
run node yarn test
run browser env PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_AUTHORITY_FAULT=1 JETBRIDGE_CENTRAL_LIVE=1 yarn test:browser
run firefox ./scripts/firefox-faults.sh
exit "$result"
