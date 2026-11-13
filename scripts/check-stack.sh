#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
./scripts/control-bench.sh check
exec node scripts/check-stack.mjs
