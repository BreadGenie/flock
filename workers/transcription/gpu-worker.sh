#!/usr/bin/env bash
# Run on the GPU host after installing the private payload under /root.
set -euo pipefail
base=/root/flock-transcription
name=flock-transcription-worker
image=ghcr.io/frappe/suite/nemotron-stt:39940b7
(( $(df -B1 --output=avail "$base" | tail -1) >= 2147483648 ))
exec docker run --name "$name" --rm --network host --gpus all --read-only \
  --cpus=1 --memory=5g --user 0:0 --security-opt=no-new-privileges --cap-drop=ALL \
  --log-driver=local --log-opt max-size=2m --log-opt max-file=2 \
  --tmpfs /tmp:rw,size=256m -v "$base:/flock:ro" \
  -e PYTHONDONTWRITEBYTECODE=1 -e PYTHONPATH=/flock/deps -e HF_HUB_OFFLINE=1 \
  -e FLOCK_TRANSCRIPTION_MODEL_CACHE=/flock/model \
  -e FLOCK_TRANSCRIPTION_CONTROL=http://127.0.0.1:18464 \
  -e FLOCK_TRANSCRIPTION_KEY_FILE=/flock/key \
  --entrypoint python "$image" /flock/worker/worker.py "$@"
