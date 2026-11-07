#!/usr/bin/env bash
# Seed npm's cache/lock with a deliberately obsolete same-version public API.
set -euo pipefail
cd "$(dirname "$0")/.."
backup=$(mktemp -d .dev/sdk-setup-check-XXXXXX)
cp packages/sdk-core/dist/index.js "$backup/index.js"
cp examples/two-person/package-lock.json "$backup/package-lock.json"
trap 'cp "$backup/index.js" packages/sdk-core/dist/index.js; cp "$backup/package-lock.json" examples/two-person/package-lock.json; rm -rf "$backup"' EXIT
printf "export class ObsoleteCall {}\n" > packages/sdk-core/dist/index.js
npm pack ./packages/sdk-core --pack-destination artifacts
(cd examples/two-person; npm install --force ../../artifacts/jetbridge-sdk-core-0.1.0.tgz)
yarn setup
yarn tsx --test tests/import.test.ts
