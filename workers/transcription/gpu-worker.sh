#!/usr/bin/env bash
# Run on the GPU host after installing the private payload under /root.
set -euo pipefail
base=/root/jetbridge-transcription
name=jetbridge-transcription-worker
image=ghcr.io/frappe/suite/nemotron-stt:39940b7
(( $(df -B1 --output=avail "$base" | tail -1) >= 2147483648 ))
exec docker run --name "$name" --rm --network host --gpus all --read-only \
  --cpus=1 --memory=5g --user 0:0 --security-opt=no-new-privileges --cap-drop=ALL \
  --log-driver=local --log-opt max-size=2m --log-opt max-file=2 \
  --tmpfs /tmp:rw,size=256m -v "$base:/jetbridge:ro" \
  -e PYTHONDONTWRITEBYTECODE=1 -e PYTHONPATH=/jetbridge/deps -e HF_HUB_OFFLINE=1 \
  -e JETBRIDGE_TRANSCRIPTION_MODEL_CACHE=/jetbridge/model \
  -e JETBRIDGE_TRANSCRIPTION_CONTROL=http://127.0.0.1:18464 \
  -e JETBRIDGE_TRANSCRIPTION_KEY_FILE=/jetbridge/key \
  --entrypoint python "$image" /jetbridge/worker/worker.py "$@"
