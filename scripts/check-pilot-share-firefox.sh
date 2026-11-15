#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PILOT_CHECK_BROWSER=firefox exec ./scripts/check-pilot-share-browser.sh "$@"
