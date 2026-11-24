#!/usr/bin/env bash
# Dedicated audio sink for synthetic WebAudio evidence on a headless devbox.
set -euo pipefail
cd "$(dirname "$0")/.."
./scripts/check-stack.sh
root="$PWD/.dev/browser-deps/pulse-deps/root/usr/lib"
export LD_LIBRARY_PATH="$root/x86_64-linux-gnu:$root/x86_64-linux-gnu/pulseaudio:$root/pulse-17.0+dfsg1/modules:$PWD/.dev/browser-deps/firefox-deps/root/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export PULSE_SERVER="unix:$PWD/.dev/pilot-share-pulse.sock"
[[ ! -e .dev/pilot-share-pulse.sock ]] || { echo 'Owned test socket already exists; refusing to share a session'; exit 1; }
# Chromium stores shared video buffers in its temporary directory. The host's
# /tmp has a separate user quota that can fail while df still reports space.
# Use an owned directory; callers can select another filesystem with TMPDIR.
browser_tmp=$(mktemp -d "${TMPDIR:-/dev/shm}/jetbridge-pilot-browser.XXXXXX")
export TMPDIR="$browser_tmp"
.dev/browser-deps/pulse-deps/root/usr/bin/pulseaudio --daemonize=no --exit-idle-time=-1 --use-pid-file=no --dl-search-path="$root/pulse-17.0+dfsg1/modules" -n --load="module-native-protocol-unix socket=$PWD/.dev/pilot-share-pulse.sock auth-anonymous=1" --load="module-null-sink sink_name=jetbridge_pilot_share" > .dev/pilot-share-pulse.log 2>&1 &
pulse_pid=$!
trap 'kill "$pulse_pid" 2>/dev/null || true; wait "$pulse_pid" 2>/dev/null || true; rm -f .dev/pilot-share-pulse.sock; rm -rf -- "$browser_tmp"' EXIT
for ((i=0;i<50;i++)); do [[ ! -S .dev/pilot-share-pulse.sock ]] || break; sleep .1; done
[[ -S .dev/pilot-share-pulse.sock ]] || { cat .dev/pilot-share-pulse.log; exit 1; }
PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 PILOT_CHECK_BROWSER="${PILOT_CHECK_BROWSER:-chromium}" node_modules/.bin/tsx "${PILOT_CHECK_SCRIPT:-scripts/check-pilot-share.ts}" "$@"
