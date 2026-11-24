#!/usr/bin/env bash
# Dedicated audio sink for synthetic WebAudio evidence on a headless devbox.
set -euo pipefail
cd "$(dirname "$0")/.."
./scripts/check-stack.sh
root="$PWD/.dev/browser-deps/pulse-deps/root/usr/lib"
export LD_LIBRARY_PATH="$root/x86_64-linux-gnu:$root/x86_64-linux-gnu/pulseaudio:$root/pulse-17.0+dfsg1/modules:$PWD/.dev/browser-deps/firefox-deps/root/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export PULSE_SERVER="unix:$PWD/.dev/firefox-fault-pulse.sock"
[[ ! -e .dev/firefox-fault-pulse.sock ]] || { echo 'Owned test socket already exists; refusing to share a session'; exit 1; }
.dev/browser-deps/pulse-deps/root/usr/bin/pulseaudio --daemonize=no --exit-idle-time=-1 --use-pid-file=no --dl-search-path="$root/pulse-17.0+dfsg1/modules" -n --load="module-native-protocol-unix socket=$PWD/.dev/firefox-fault-pulse.sock auth-anonymous=1" --load="module-null-sink sink_name=jetbridge_fault" > .dev/firefox-fault-pulse.log 2>&1 &
pulse_pid=$!
trap 'kill "$pulse_pid" 2>/dev/null || true; wait "$pulse_pid" 2>/dev/null || true; rm -f .dev/firefox-fault-pulse.sock' EXIT
for ((i=0;i<50;i++)); do [[ ! -S .dev/firefox-fault-pulse.sock ]] || break; sleep .1; done
[[ -S .dev/firefox-fault-pulse.sock ]] || { cat .dev/firefox-fault-pulse.log; exit 1; }
PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 FAULT_BROWSER=firefox yarn test:browser -c playwright.fault.config.ts "$@"
