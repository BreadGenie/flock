#!/usr/bin/env bash
# Executed on the experiment VM. Only this directory, image and container are owned.
set -euxo pipefail
hostname
printf 'SOURCE_SHA=%s\n' "$SOURCE_SHA"
work=$(mktemp -d /tmp/jetbridge-batch1.XXXXXX)
image=mcr.microsoft.com/playwright:v1.58.2-noble
owned_image=0
container=$(basename "$work")
cleanup() {
  status=$?
  trap - EXIT
  docker rm -f "$container" || true
  if [[ "$owned_image" == 1 ]]; then docker image rm "$image"; fi
  rm -rf "$work"
  sysctl net.core.rmem_max net.core.wmem_max
  docker ps -a --no-trunc
  docker images -q | wc -l
  ls /tmp
  exit "$status"
}
trap cleanup EXIT
sysctl net.core.rmem_max net.core.wmem_max
if ! docker image inspect "$image" >/dev/null 2>&1; then owned_image=1; docker pull "$image"; fi
tar -xzf - -C "$work"
overall=0
for N in ${COUNTS:-100 250 500 1000}; do
  # Failure is retained per row. Continue after media failure, stop on host pressure.
  if ! python3 -c 'from pathlib import Path; import sys; m=float(Path("/proc/pressure/memory").read_text().split("avg10=")[1].split()[0]); c=float(Path("/proc/pressure/cpu").read_text().split("avg10=")[1].split()[0]); sys.exit(m>0.1 or c>50)'; then echo PRESSURE_STOP;exit 3;fi
  set +e
  docker run --rm --name "$container" --network host --memory=6g --cpus=3 --shm-size=512m -e N="$N" -e SOURCE_SHA="$SOURCE_SHA" -v "$work:/work:ro" -w /work "$image" node tests/load/webrtc-generator.mjs
  result=$?
  set -e
  if [[ $result != 0 ]];then overall=2;fi
  printf 'ROW_N=%s ROW_EXIT=%s\n' "$N" "$result"
done
exit "$overall"
