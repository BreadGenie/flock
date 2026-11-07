#!/usr/bin/env bash
set -euo pipefail
hostname
printf 'SOURCE_SHA=%s N=%s ROOM=%s\n' "$SOURCE_SHA" "$N" "$ROOM"
image=mcr.microsoft.com/playwright@sha256:6446946a1d9fd62d9ae501312a2d76a43ee688542b21622056a372959b65d63d
container=;owned_image=0;original_nofile=$(ulimit -Sn)
work=$(mktemp -d /tmp/jetbridge-batch3-sdk.XXXXXX)
cleanup(){
 status=$?;trap - EXIT HUP INT TERM
 if [[ -n $container ]];then docker logs "$container" || true;docker container stop --time 3 "$container" >/dev/null || true;docker container rm "$container" || true;fi
 if [[ $owned_image == 1 ]];then docker image rm "$image" || true;fi
 python3 -c 'import pathlib,shutil,sys;p=pathlib.Path(sys.argv[1]);assert p.parent==pathlib.Path("/tmp") and p.name.startswith("jetbridge-batch3-sdk.") and not p.is_symlink();shutil.rmtree(p)' "$work"
 ulimit -Sn "$original_nofile"
 printf 'NOFILE_AFTER=%s\n' "$(ulimit -Sn)"
 sysctl net.core.rmem_max net.core.wmem_max
 docker ps -a --no-trunc;docker images -q | wc -l;ls /tmp
 printf 'REMOTE_EXIT=%s\n' "$status";exit "$status"
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
trap 'exit 129' HUP
printf 'OWNED_WORK=%s NOFILE_BEFORE=%s\n' "$work" "$original_nofile"
sysctl net.core.rmem_max net.core.wmem_max
docker ps -a --no-trunc;docker images -q | wc -l;ls /tmp
cat /proc/meminfo /proc/pressure/cpu /proc/pressure/memory
ulimit -Sn 8192
tar -xzf - -C "$work"
sha256sum "$work/sdk-storm-client.cjs"
if ! docker image inspect "$image" >/dev/null 2>&1;then owned_image=1;docker pull "$image";fi
container=$(docker run -d --name "$(basename "$work")" --network host --memory=2g --ulimit nofile=8192:8192 -v "$work:/work:ro" -w /work -e STORM_BASE=http://103.48.90.246:7898 -e ROOM="$ROOM" -e N="$N" "$image" bash -c 'node --version;node sdk-storm-client.cjs')
while [[ $(docker inspect --format '{{.State.Running}}' "$container") == true ]];do
 docker stats --no-stream --format 'SDK_CONTAINER_SAMPLE {{json .}}' "$container"
 python3 -c 'from pathlib import Path;import sys;p=lambda k:float(Path("/proc/pressure/"+k).read_text().split("avg10=")[1].split()[0]);print("REMOTE_PRESSURE",p("cpu"),p("memory"));sys.exit(p("cpu")>50 or p("memory")>0.1)' || { echo REMOTE_PRESSURE_STOP;exit 3; }
 sleep 1
done
status=$(docker wait "$container")
exit "$status"
