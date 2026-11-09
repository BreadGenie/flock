#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$PWD/.dev/scale-batch-2
printf '%s  %s\n' 0335f314b6e7bfe08c3d0cfaa7c19db961b7b99fb20be62b0a826c992ad14e0f "$work/go.tgz" | sha256sum -c -
export GOPATH="$work/gopath" GOCACHE="$work/cache" GOTOOLCHAIN=local CGO_ENABLED=0
"$work/go/bin/go" version
"$work/go/bin/gofmt" -w tools/throughput/main.go
"$work/go/bin/go" -C tools/throughput build -mod=readonly -trimpath -o "$PWD/.dev/scale-batch-6/throughput" .
sha256sum .dev/scale-batch-6/throughput tools/throughput/{go.mod,main.go}
