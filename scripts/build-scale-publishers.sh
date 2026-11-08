#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$PWD/.dev/scale-batch-2"
[[ -x "$work/go/bin/go" ]] || ./scripts/build-scale-receivers.sh
export GOTOOLCHAIN=local GOPATH="$work/gopath" GOCACHE="$work/cache"
"$work/go/bin/go" version
"$work/go/bin/go" -C tools/publishers mod verify
"$work/go/bin/go" -C tools/publishers build -mod=readonly -trimpath -o ../../.dev/scale-batch-6/publishers .
sha256sum .dev/scale-batch-6/publishers
