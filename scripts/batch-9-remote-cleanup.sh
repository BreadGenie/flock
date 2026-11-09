#!/usr/bin/env bash
# Exact objects from this batch's initially empty Docker inventory; no prune.
# Batch 9 never created a throughput container and made no sysctl writes.
set -euo pipefail
work=/tmp/jetbridge-batch9.lzSnG5
hostname
date -u +%FT%TZ
[[ "$(readlink -f -- "$work")" == "$work" && -d "$work/repo" ]]
docker inspect --format '{{.Id}} {{.Name}} {{.Config.Image}} {{json .Mounts}}' jetbridge-batch9-stack
docker stop --time 30 jetbridge-batch9-stack
docker rm jetbridge-batch9-stack
docker image rm jetbridge-batch9-runtime:latest
# ubuntu:26.04 stays: a foreign exited container (fbb906694e91, not this
# batch) references the same digest; force-removing shared inventory would
# disturb another experiment. It was absent from the before-state inventory.
docker image rm ubuntu:26.04 || echo 'SHARED_IMAGE_RETAINED=ubuntu:26.04'
rm -rf -- "$work"
printf 'OWNED_DIRECTORY_REMOVED=%s\n' "$work"
[[ ! -e "$work" ]]
printf 'SYSCTL_POLICY=unchanged_no_writes\n'
sysctl net.core.rmem_max net.core.wmem_max net.core.netdev_max_backlog net.ipv4.udp_rmem_min net.ipv4.udp_wmem_min
[[ "$(sysctl -n net.core.rmem_max)" == 4194304 && "$(sysctl -n net.core.wmem_max)" == 4194304 && "$(sysctl -n net.core.netdev_max_backlog)" == 1000 && "$(sysctl -n net.ipv4.udp_rmem_min)" == 4096 && "$(sysctl -n net.ipv4.udp_wmem_min)" == 4096 ]]
docker ps -a
docker images
ls /tmp
