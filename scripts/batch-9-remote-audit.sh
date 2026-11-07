#!/usr/bin/env bash
# Read-only snapshot; invoke through the authorized SSH connection.
set -euo pipefail
hostname
date -u +%FT%TZ
uname -a
nproc
free -b
sysctl net.core.rmem_max net.core.wmem_max net.core.netdev_max_backlog net.ipv4.udp_rmem_min net.ipv4.udp_wmem_min
docker ps -a
docker images
docker images -a --no-trunc
docker ps -aq | xargs -r docker inspect --format '{{.Id}} {{.Name}} {{.Config.Image}} {{.State.Status}} {{json .HostConfig.PortBindings}} {{json .Mounts}}'
ls /tmp
ss -lntup
