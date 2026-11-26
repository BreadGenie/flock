#!/usr/bin/env bash
# Execute via ssh on the explicitly authorized experiment host only.
set -euxo pipefail
work=/tmp/jetbridge-scale-64b99a7
[[ -d "$work" && -f "$work/runtime.tgz" ]]
hostname
uname -a
docker ps -a --no-trunc
ls -la /tmp
rmem=$(sysctl -n net.core.rmem_max)
wmem=$(sysctl -n net.core.wmem_max)
image=node:24-trixie-slim
had_image=$(docker image ls -q "$image")
cleanup() {
  status=$?
  set +e
  sysctl -w net.core.rmem_max="$rmem" net.core.wmem_max="$wmem"
  sysctl net.core.rmem_max net.core.wmem_max
  docker rm -f jetbridge-scale-64b99a7
  if [[ -z "$had_image" ]]; then docker image rm "$image"; fi
  rm -rf -- "$work"
  docker ps -a --no-trunc
  ls -la /tmp
  echo "REMOTE_EXIT=$status"
  exit "$status"
}
trap cleanup EXIT
cd "$work"
tar -xzf runtime.tgz
# Print real Linux doubled socket grants before and after runtime-only ceiling changes.
grants() { python3 - <<'PY'
import socket
s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM)
for opt in [socket.SO_RCVBUF,socket.SO_SNDBUF]:
 s.setsockopt(socket.SOL_SOCKET,opt,16777216)
 print('requested=16777216 option=%s actual=%s'%(opt,s.getsockopt(socket.SOL_SOCKET,opt)))
s.close()
PY
}
grants
docker pull "$image"
run() { docker run --rm --name jetbridge-scale-64b99a7 --network none --memory 2g --pids-limit 64 -v "$work:/work" -w /work -e SOURCE_SHA=15486fc -e N="$1" -e BURST="${2:-1}" -e BUFFER=16777216 -e SECONDS=5 "$image" node tests/load/rtp.mjs; }
for n in 2 25 100 250 500 1000; do run "$n"; done
run 250 20
# Preserve any pre-existing ceiling higher than requested test ceiling.
(( rmem >= 33554432 )) || sysctl -w net.core.rmem_max=33554432
(( wmem >= 33554432 )) || sysctl -w net.core.wmem_max=33554432
grants
run 250 20
