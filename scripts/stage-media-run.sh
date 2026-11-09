#!/usr/bin/env bash
# Shared-stage effect measurement: pipe representations + per-receiver bandwidth
# with independent divergent demand vs stage-followed demand.
set -euo pipefail
cd "$(dirname "$0")/.."
MODE="${1:?independent|stage}"
ROOM="stage-$(date +%s)"
PUBN="${PUBN:-24}"
RECN="${RECN:-12}"
ART="docs/scale-batch-8-artifacts"
TAG="$MODE-$PUBN"
HOST_LOG="$ART/stage-media-$TAG-host.log"
RECV_LOG="$ART/stage-media-$TAG-receivers.jsonl"
export JETBRIDGE_ROOM_WORKER_PARTICIPANT_LIMIT=8
if [[ "$MODE" == independent ]]; then export JETBRIDGE_SHARED_STAGE_THRESHOLD=1004; else export JETBRIDGE_SHARED_STAGE_THRESHOLD=10; fi
node_modules/.bin/tsx tests/load/stage-media-host.ts >"$HOST_LOG" 2>&1 &
HOST_PID=$!
cleanup(){ status=$?; kill "$HOST_PID" 2>/dev/null || true; wait "$HOST_PID" 2>/dev/null || true; kill "$PUB_PID" 2>/dev/null || true; exit "$status"; }
trap cleanup EXIT
for i in {1..100}; do curl -fsS http://127.0.0.1:7898/ >/dev/null 2>&1 && break; sleep .1; done
FR=.dev/scale-batch-6/capture-local
Q=$(ls "$FR"/layer0/video-*.frames 2>/dev/null | head -1)
H=$(ls "$FR"/layer1/video-*.frames 2>/dev/null | head -1)
F=$(ls "$FR"/layer2/video-*.frames 2>/dev/null | head -1)
SCREEN=$(ls "$FR"/layer2/video-a812*.frames 2>/dev/null | head -1)
[ -n "$SCREEN" ] || SCREEN="$F"
AUDIO=$(ls "$FR"/layer0/audio-*.frames 2>/dev/null | head -1)
.dev/scale-batch-6/publishers -url http://127.0.0.1:7898 -room "$ROOM" -n "$PUBN" \
  -q "$Q" -h "$H" -f "$F" -screen "$SCREEN" -audio "$AUDIO" >"$ART/stage-media-$TAG-publishers.log" 2>&1 &
PUB_PID=$!
for i in {1..180}; do grep -q publishersReady "$ART/stage-media-$TAG-publishers.log" 2>/dev/null && break; sleep 1; done
sleep 5
: >"$RECV_LOG"; rm -f "$RECV_LOG".g0 "$RECV_LOG".g1 "$RECV_LOG".g2
run_recv(){ tag=$1; shift; .dev/scale-batch-2/receivers -url http://127.0.0.1:7898 -room "$ROOM" "$@" >>"$RECV_LOG.$tag" 2>"$ART/stage-media-$TAG-recv-$tag.log"; }
# Sample pipe state while receivers hold media, not after they leave.
( sleep 20; curl -fsS http://127.0.0.1:7899/health >"$ART/stage-media-$TAG-health-1.log" 2>&1; sleep 15; curl -fsS http://127.0.0.1:7899/health >"$ART/stage-media-$TAG-health-2.log" 2>&1 ) &
SAMPLE_PID=$!
if [[ "$MODE" == independent ]]; then
  if [[ "$PUBN" -gt 24 ]]; then OFFS="0 13 26"; else OFFS="0 8 16"; fi
  i=0
  for off in $OFFS; do
    ( run_recv g$i -subject-prefix "ind-g$i" -n 4 -burst 1 -warmup 10s -hold 30s -camera-layer 0 -visible-offset "$off" ) &
    eval "P$i=\$!"; i=$((i+1)); sleep 4
  done
  wait "$P0" "$P1" "$P2" "$SAMPLE_PID"
  cat "$RECV_LOG".g0 "$RECV_LOG".g1 "$RECV_LOG".g2 >"$RECV_LOG"
else
  run_recv g0 -subject-prefix "stg" -n "$RECN" -burst 2 -warmup 10s -hold 30s -camera-layer 0 -stage-follow
  wait "$SAMPLE_PID"
  cat "$RECV_LOG".g0 >"$RECV_LOG"
fi
echo "ROOM=$ROOM"
