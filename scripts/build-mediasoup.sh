#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(node -p "require('./node_modules/mediasoup/package.json').version")" == 3.19.19 ]]
for patchfile in native/mediasoup/*.patch; do
  if patch --dry-run --silent -d node_modules/mediasoup -p1 < "$patchfile" >/dev/null 2>&1; then
    patch -d node_modules/mediasoup -p1 < "$patchfile"
  else
    patch --dry-run --silent -R -d node_modules/mediasoup -p1 < "$patchfile" >/dev/null
  fi
done
(cd node_modules/mediasoup; PYTHON="$OLDPWD/.dev/python/bin/python" MEDIASOUP_MAX_CORES="${BUILD_JOBS:-4}" node npm-scripts.mjs worker:build)
node scripts/build-mediasoup-bindings.mjs
sha256sum node_modules/mediasoup/worker/out/Release/mediasoup-worker > .dev/native-worker.sha256
