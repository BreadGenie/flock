#!/usr/bin/env bash
set -euo pipefail
for endpoint in "http://127.0.0.1:${SERVER_PORT:-7880}/health" "http://127.0.0.1:${DEMO_PORT:-7881}/config"; do
  curl --fail --silent --show-error --max-time 3 "$endpoint" >/dev/null || {
    echo "Browser gate refused: stack unhealthy at $endpoint; run ./scripts/dev.sh start and verify health" >&2
    exit 1
  }
done
