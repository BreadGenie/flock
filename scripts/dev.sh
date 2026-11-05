#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
mkdir -p .dev
export SERVER_PORT="${SERVER_PORT:-7880}" DEMO_PORT="${DEMO_PORT:-7881}" RTC_PORT="${RTC_PORT:-50000}"
export JETBRIDGE_DATA_DIR="${JETBRIDGE_DATA_DIR:-$ROOT/.dev/data}"
export JETBRIDGE_CREDENTIALS="${JETBRIDGE_CREDENTIALS:-$JETBRIDGE_DATA_DIR/backend-alpha.json}"
running() {
  local name="$1" pid expected_cwd cmdline
  [[ -f ".dev/$name.pid" ]] || return 1
  pid=$(cat ".dev/$name.pid")
  [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null || return 1
  [[ -r "/proc/$pid/cmdline" ]] || return 1
  expected_cwd="$ROOT"
  [[ "$name" != demo ]] || expected_cwd="$ROOT/examples/two-person"
  [[ "$(readlink "/proc/$pid/cwd" 2>/dev/null)" == "$expected_cwd" ]] || return 1
  cmdline=$(tr '\0' ' ' < "/proc/$pid/cmdline")
  case "$name:$cmdline" in
    'server:node packages/server/dist/index.js '|'demo:node backend.mjs ') return 0 ;;
    *) return 1 ;;
  esac
}
stop() {
  for name in demo server; do
    if running "$name"; then
      pid=$(cat ".dev/$name.pid")
      kill "$pid"
      for i in {1..50}; do running "$name" || break; sleep .1; done
      if running "$name"; then echo "$name did not exit; refusing to remove PID file"; return 1; fi
    fi
    rm -f ".dev/$name.pid"
  done
}
case "${1:-status}" in
  start)
    if running server || running demo; then echo 'Stack already running; use status or stop'; exit 1; fi
    [[ -f examples/two-person/dist/index.html ]] || { echo 'Run yarn install && yarn setup first'; exit 1; }
    # Verify ports before starting anything; never attach to someone else’s listener.
    node --input-type=module -e 'import net from "node:net";import dgram from "node:dgram"; for(const port of [Number(process.env.SERVER_PORT),Number(process.env.DEMO_PORT)]){const s=net.createServer();await new Promise((r,j)=>{s.once("error",j);s.listen(port,"127.0.0.1",r)});await new Promise(r=>s.close(r));}const s=dgram.createSocket("udp4");await new Promise((r,j)=>{s.once("error",j);s.bind(Number(process.env.RTC_PORT),process.env.RTC_LISTEN_IP ?? "127.0.0.1",r)});s.close();'
    setsid nohup node packages/server/dist/index.js >.dev/server.log 2>&1 < /dev/null & echo $! >.dev/server.pid
    trap 'stop' ERR
    for i in {1..100}; do
      if curl -fsS "http://127.0.0.1:$SERVER_PORT/health" >/dev/null 2>&1; then break; fi
      sleep .1
    done
    curl -fsS "http://127.0.0.1:$SERVER_PORT/health" >/dev/null
    (cd examples/two-person; exec setsid nohup node backend.mjs) >.dev/demo.log 2>&1 < /dev/null & echo $! >.dev/demo.pid
    for i in {1..50}; do if curl -fsS "http://127.0.0.1:$DEMO_PORT/config" >/dev/null 2>&1; then break; fi; sleep .1; done
    curl -fsS "http://127.0.0.1:$DEMO_PORT/config" >/dev/null
    echo "Jetbridge ready: http://127.0.0.1:$DEMO_PORT (logs/PIDs: $ROOT/.dev)"
    ;;
  stop) stop ;;
  status) for name in server demo; do if running "$name"; then echo "$name running PID $(cat ".dev/$name.pid")"; else echo "$name stopped"; fi; done ;;
  *) echo 'Usage: scripts/dev.sh start|stop|status'; exit 2 ;;
esac
