#!/usr/bin/env bash
set -euo pipefail
work=${1:?owned remote work}
[[ "$work" == /tmp/jetbridge-batch6.* && -f "$work/source-sha" ]]
python=$(cat "$work/python-path")
docker run -d --name jetbridge-batch6-stack --network host --memory 48g --pids-limit 4096 --ulimit nofile=131072:131072 \
 -v "$work:/work" -v "$work/repo:/home/t3code/projects/jetbridge" \
 -v "$work/python:$python" -v "$work/python:/home/t3code/.local/share/uv/python/cpython-3.14-linux-x86_64-gnu" \
 jetbridge-batch6-runtime bash /work/batch-6-container-start.sh
docker image inspect jetbridge-batch6-runtime --format '{{.Id}}'
