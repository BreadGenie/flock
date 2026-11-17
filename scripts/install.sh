#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Kernel 7 has no upstream prebuild for mediasoup 3.19.19. Use a private
# pip-capable interpreter for the upstream source-build fallback.
if ! "${PYTHON:-python3}" -m pip --version >/dev/null 2>&1; then
  command -v uv >/dev/null || { echo 'Missing python3 pip. Provide a pip-capable PYTHON, or install uv without sudo.'; exit 1; }
  [[ -x .dev/python/bin/python ]] || uv venv --seed .dev/python
  export PYTHON="$PWD/.dev/python/bin/python"
fi
ONNXRUNTIME_NODE_INSTALL=skip yarn install --frozen-lockfile --non-interactive
./scripts/build-mediasoup.sh
yarn setup
