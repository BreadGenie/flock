#!/usr/bin/env bash
set -euo pipefail
git rev-parse HEAD
git diff --exit-code HEAD -- packages tests tools native playwright.fault.config.ts
git log --oneline main..HEAD
sha256sum packages/server/src/{index,selection,demand}.ts packages/sdk-core/src/index.ts packages/sdk-core/dist/index.js tools/receivers/main.go scripts/mediasoup-release.json node_modules/mediasoup/worker/out/Release/mediasoup-worker .dev/scale-batch-2/receivers
find examples -path '*/node_modules/@jetbridge/sdk-core/dist/index.js' -exec sha256sum '{}' +
rg -n 'maxParticipants|1004|25|49|720|1080|3000|800|200|6|80' packages/server/src/selection.ts packages/server/src/demand.ts

rg -n 'participantLimit =|1004|createAudioLevelObserver|interval:200|threshold' packages/server/src/index.ts
rg -n 'ideal:1280|ideal:1920|scaleResolutionDownBy' packages/sdk-core/src/index.ts
