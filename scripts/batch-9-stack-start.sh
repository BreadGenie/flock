#!/usr/bin/env bash
set -euo pipefail
work=${1:?owned remote work}
[[ "$work" == /tmp/jetbridge-batch9.* && -f "$work/source-sha" ]]
python=$(cat "$work/python-path")
docker run -d --name jetbridge-batch9-stack --network host --memory 48g --pids-limit 4096 --ulimit nofile=131072:131072 \
 -v "$work:/work" -v "$work/repo:/home/t3code/projects/jetbridge" \
 -v "$work/python:$python" -v "$work/python:/home/t3code/.local/share/uv/python/cpython-3.14-linux-x86_64-gnu" \
 jetbridge-batch9-runtime bash /work/batch-9-container-start.sh
docker exec jetbridge-batch9-stack mkdir -p /work/bin
docker exec jetbridge-batch9-stack ln -sf /work/node /work/bin/node
docker image inspect jetbridge-batch9-runtime --format '{{.Id}}'
