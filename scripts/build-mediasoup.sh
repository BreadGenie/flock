#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(node -p "require('./node_modules/mediasoup/package.json').version")" == 3.19.19 ]]
python3 scripts/apply-native-patches.py
(cd node_modules/mediasoup; PYTHON="$OLDPWD/.dev/python/bin/python" MEDIASOUP_MAX_CORES="${BUILD_JOBS:-4}" node npm-scripts.mjs worker:build)
node scripts/build-mediasoup-bindings.mjs
sha256sum node_modules/mediasoup/worker/out/Release/mediasoup-worker > .dev/native-worker.sha256
