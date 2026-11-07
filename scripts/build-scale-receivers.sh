#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$PWD/.dev/scale-batch-2
mkdir -p "$work"
if [[ ! -x "$work/go/bin/go" ]];then
 curl -fsSL https://go.dev/dl/go1.25.3.linux-amd64.tar.gz -o "$work/go.tgz"
 echo "0335f314b6e7bfe08c3d0cfaa7c19db961b7b99fb20be62b0a826c992ad14e0f  $work/go.tgz" | sha256sum -c -
 tar -xzf "$work/go.tgz" -C "$work"
fi
export GOPATH="$work/gopath" GOCACHE="$work/cache" GOTOOLCHAIN=local
"$work/go/bin/go" version
"$work/go/bin/go" -C tools/receivers mod verify
"$work/go/bin/go" -C tools/receivers build -mod=readonly -trimpath -o "$work/receivers" .
sha256sum "$work/receivers"
