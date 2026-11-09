#!/usr/bin/env bash
# Exact objects from this batch's initially empty Docker inventory; no prune.
set -euo pipefail
work=/tmp/jetbridge-batch9.v7L90f
hostname
date -u +%FT%TZ
[[ "$(readlink -f -- "$work")" == "$work" && -f "$work/throughput" && -d "$work/repo" ]]
for name in jetbridge-batch9-stack jetbridge-batch9-throughput;do docker inspect --format '{{.Id}} {{.Name}} {{.Config.Image}} {{json .Mounts}}' "$name";done
docker inspect --format '{{.Id}} {{.Name}} {{.Config.Image}} {{.State.Status}}' e3665ee1e7d4
docker stop --time 30 jetbridge-batch9-stack jetbridge-batch9-throughput
docker rm jetbridge-batch9-stack jetbridge-batch9-throughput e3665ee1e7d4
docker image rm jetbridge-batch9-runtime:latest ubuntu:26.04
rm -rf -- "$work"
printf 'OWNED_DIRECTORY_REMOVED=%s\n' "$work"
[[ ! -e "$work" ]]
printf 'SYSCTL_POLICY=unchanged_no_writes\n'
sysctl net.core.rmem_max net.core.wmem_max net.core.netdev_max_backlog net.ipv4.udp_rmem_min net.ipv4.udp_wmem_min
[[ "$(sysctl -n net.core.rmem_max)" == 4194304 && "$(sysctl -n net.core.wmem_max)" == 4194304 && "$(sysctl -n net.core.netdev_max_backlog)" == 1000 && "$(sysctl -n net.ipv4.udp_rmem_min)" == 4096 && "$(sysctl -n net.ipv4.udp_wmem_min)" == 4096 ]]
docker ps -a
docker images
ls /tmp
ss -lntup
