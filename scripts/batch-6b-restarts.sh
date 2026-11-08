#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
for i in {1..5}; do
 echo "RESTART=$i"
 ./scripts/dev.sh stop && ./scripts/dev.sh start
 ./scripts/check-stack.sh
 echo "RESTART=$i HEALTHY"
done
./scripts/central-local.sh start
./scripts/central-local.sh status
