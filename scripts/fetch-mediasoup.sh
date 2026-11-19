#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "$(uname -s):$(uname -m)" != Linux:x86_64 ]]; then
  echo 'The pinned mediasoup worker requires Linux x64.' >&2
  exit 1
fi

mapfile -t pin < <(node -e '
  const p = require("./scripts/mediasoup-release.json");
  console.log([p.repository, p.version, p.tag, p.commit,
    p.worker.asset, p.worker.sha256, p.bindings.asset, p.bindings.sha256].join("\n"));
')
repository=${pin[0]}
version=${pin[1]}
tag=${pin[2]}
commit=${pin[3]}
worker_asset=${pin[4]}
worker_sha=${pin[5]}
bindings_asset=${pin[6]}
bindings_sha=${pin[7]}
module=node_modules/mediasoup
binary=$module/worker/out/Release/mediasoup-worker

[[ "$(node -p "require('./$module/package.json').version")" == "$version" ]] || {
  echo "Install the locked mediasoup npm package ($version) first." >&2
  exit 1
}

mkdir -p .dev "$(dirname "$binary")"
exec 9>.dev/mediasoup-install.lock
flock 9
stage=$(mktemp -d .dev/mediasoup-install.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT

if [[ -n "${JETBRIDGE_MEDIASOUP_SOURCE:-}" ]]; then
  src=$(realpath "$JETBRIDGE_MEDIASOUP_SOURCE")
  [[ "$(git -C "$src" rev-parse HEAD)" == "$commit" ]] &&
    [[ -z "$(git -C "$src" status --porcelain)" ]] || {
      echo "Source build requires a clean fork checkout at $commit." >&2
      exit 1
    }
  (
    cd "$src"
    # Build from locally cached npm/Meson inputs and an already provisioned
    # worker build environment. Force regeneration after switching releases.
    unset MEDIASOUP_WORKER_BIN MEDIASOUP_OUT_DIR MEDIASOUP_INSTALL_DIR MEDIASOUP_BUILDTYPE BUILD_DIR
    export npm_config_offline=true PIP_NO_INDEX=1
    export MESON_ARGS="${MESON_ARGS:-} --wrap-mode=nodownload"
    npm ci --ignore-scripts --offline --no-audit
    npm run flatc:node
    npm run typescript:build
    npm run worker:build
  )
  install -m 0755 "$src/worker/out/Release/mediasoup-worker" "$stage/$worker_asset"
  cp -a "$src/node/lib" "$stage/lib"
  digest=$(sha256sum "$stage/$worker_asset" | cut -d' ' -f1)
else
  [[ "$worker_sha" =~ ^[a-f0-9]{64}$ && "$bindings_sha" =~ ^[a-f0-9]{64}$ ]] || {
    echo "Missing SHA-256 pin for $repository $tag." >&2
    exit 1
  }
  cache=${JETBRIDGE_MEDIASOUP_RELEASE_DIR:-.dev/mediasoup-release/$tag}
  if [[ -f "$cache/$worker_asset" && -f "$cache/$bindings_asset" ]]; then
    cp "$cache/$worker_asset" "$cache/$bindings_asset" "$stage/"
  else
    gh release download "$tag" --repo "$repository" --dir "$stage" \
      --pattern "$worker_asset" --pattern "$bindings_asset"
  fi
  (
    cd "$stage"
    printf '%s  %s\n' "$worker_sha" "$worker_asset" "$bindings_sha" "$bindings_asset" | sha256sum --check --strict
    tar -xzf "$bindings_asset" --no-same-owner
  )
  if [[ -z "${JETBRIDGE_MEDIASOUP_RELEASE_DIR:-}" ]]; then
    mkdir -p "$cache"
    cp "$stage/$worker_asset" "$stage/$bindings_asset" "$cache/"
  fi
  digest=$worker_sha
fi
[[ -f "$stage/lib/index.js" && -f "$stage/lib/fbs/transport/set-deadlines-request.js" ]]

install -m 0755 "$stage/$worker_asset" "$stage/mediasoup-worker"
mv "$module/node/lib" "$stage/npm-lib"
if ! mv "$stage/lib" "$module/node/lib"; then
  mv "$stage/npm-lib" "$module/node/lib"
  exit 1
fi
if ! mv -f "$stage/mediasoup-worker" "$binary"; then
  mv "$module/node/lib" "$stage/lib"
  mv "$stage/npm-lib" "$module/node/lib"
  exit 1
fi
printf '%s  %s\n' "$digest" "$binary" > "$stage/native-worker.sha256"
mv -f "$stage/native-worker.sha256" .dev/native-worker.sha256
if [[ -n "${JETBRIDGE_MEDIASOUP_SOURCE:-}" ]]; then
  printf '%s %s\n' "$commit" "$digest" > "$stage/mediasoup-local-build"
  mv -f "$stage/mediasoup-local-build" .dev/mediasoup-local-build
else
  rm -f .dev/mediasoup-local-build
fi
printf 'mediasoup %s worker SHA-256 %s\n' "$tag" "$digest"
