#!/usr/bin/env bash
set -euo pipefail
hostname
nproc
free -h
docker ps -a
docker images
ls /tmp
sysctl net.core.rmem_max net.core.wmem_max net.core.netdev_max_backlog net.ipv4.udp_rmem_min net.ipv4.udp_wmem_min
work=$(mktemp -d /tmp/jetbridge-batch9.XXXXXX)
chmod 700 "$work"
printf '%s\n' "$SOURCE_SHA" > "$work/source-sha"
sysctl -n net.core.rmem_max > "$work/rmem.original"
sysctl -n net.core.wmem_max > "$work/wmem.original"
docker image ls -q --no-trunc > "$work/images.before"
printf 'BATCH9_WORK=%s\n' "$work"
docker pull ubuntu:26.04
docker image inspect ubuntu:26.04 --format '{{json .RepoDigests}}'
