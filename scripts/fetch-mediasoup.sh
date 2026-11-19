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
    p.worker.asset, p.worker.sha256].join("\n"));
')
repository=${pin[0]}
version=${pin[1]}
tag=${pin[2]}
commit=${pin[3]}
worker_asset=${pin[4]}
worker_sha=${pin[5]}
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
build=
trap 'rm -rf -- "$stage"; if [[ -n "$build" ]]; then rm -rf -- "$build"; fi' EXIT

if [[ -n "${JETBRIDGE_MEDIASOUP_SOURCE:-}" ]]; then
  src=$(realpath "$JETBRIDGE_MEDIASOUP_SOURCE")
  [[ "$(git -C "$src" rev-parse HEAD)" == "$commit" ]] &&
    [[ -z "$(git -C "$src" status --porcelain)" ]] || {
      echo "Source build requires a clean fork checkout at $commit." >&2
      exit 1
    }
  build=$(mktemp -d /dev/shm/jetbridge-mediasoup.XXXXXXXX)
  (
    cd "$src"
    # Build from locally cached npm/Meson inputs and an already provisioned
    # worker build environment.
    unset MEDIASOUP_WORKER_BIN MEDIASOUP_OUT_DIR MEDIASOUP_INSTALL_DIR MEDIASOUP_BUILDTYPE BUILD_DIR
    export npm_config_offline=true PIP_NO_INDEX=1
    export MESON_ARGS="${MESON_ARGS:-} --wrap-mode=nodownload"
    npm ci --ignore-scripts --offline --no-audit
    env MEDIASOUP_INSTALL_DIR="$build/Release" BUILD_DIR="$build/build" npm run worker:build
  )
  install -m 0755 "$build/Release/mediasoup-worker" "$stage/$worker_asset"
  digest=$(sha256sum "$stage/$worker_asset" | cut -d' ' -f1)
else
  [[ "$worker_sha" =~ ^[a-f0-9]{64}$ ]] || {
    echo "Missing SHA-256 pin for $repository $tag." >&2
    exit 1
  }
  cache=${JETBRIDGE_MEDIASOUP_RELEASE_DIR:-.dev/mediasoup-release/$tag}
  if [[ -f "$cache/$worker_asset" ]]; then
    cp "$cache/$worker_asset" "$stage/"
  else
    gh release download "$tag" --repo "$repository" --dir "$stage" \
      --pattern "$worker_asset"
  fi
  (
    cd "$stage"
    printf '%s  %s\n' "$worker_sha" "$worker_asset" | sha256sum --check --strict
  )
  if [[ -z "${JETBRIDGE_MEDIASOUP_RELEASE_DIR:-}" ]]; then
    mkdir -p "$cache"
    cp "$stage/$worker_asset" "$cache/"
  fi
  digest=$worker_sha
fi
install -m 0755 "$stage/$worker_asset" "$stage/mediasoup-worker"
mv -f "$stage/mediasoup-worker" "$binary"
printf '%s  %s\n' "$digest" "$binary" > "$stage/native-worker.sha256"
mv -f "$stage/native-worker.sha256" .dev/native-worker.sha256
if [[ -n "${JETBRIDGE_MEDIASOUP_SOURCE:-}" ]]; then
  printf '%s %s\n' "$commit" "$digest" > "$stage/mediasoup-local-build"
  mv -f "$stage/mediasoup-local-build" .dev/mediasoup-local-build
else
  rm -f .dev/mediasoup-local-build
fi
printf 'mediasoup %s worker SHA-256 %s\n' "$tag" "$digest"
