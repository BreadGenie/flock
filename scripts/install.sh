#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# The npm package supplies dependencies and package metadata. Its postinstall
# skips the upstream worker when the verified worker path is supplied.
export MEDIASOUP_WORKER_BIN="$PWD/node_modules/mediasoup/worker/out/Release/mediasoup-worker"
# Refill a package moved aside after the bindings verification failed.
yarn_options=(--frozen-lockfile --non-interactive --check-files)
if [[ -n "${JETBRIDGE_MEDIASOUP_SOURCE:-}" ]]; then
  yarn_options+=(--offline)
  export npm_config_offline=true
fi
ONNXRUNTIME_NODE_INSTALL=skip yarn install "${yarn_options[@]}"
./scripts/fetch-mediasoup.sh
yarn setup
