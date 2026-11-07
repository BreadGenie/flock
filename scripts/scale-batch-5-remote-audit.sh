#!/usr/bin/env bash
# Read-only; run on the named remote rig through the authorized SSH identity.
set -euo pipefail
hostname
sysctl net.core.rmem_max net.core.wmem_max net.core.rmem_default net.core.wmem_default
printf 'REMOTE_NOFILE=%s\n' "$(ulimit -Sn)"
dirs=$(find /tmp -maxdepth 1 -name 'jetbridge-batch5.*' -print)
printf 'OWNED_DIRECTORIES=%s\n' "$dirs"
containers=$(docker ps -a --format '{{.ID}} {{.Names}} {{.Labels}}' | grep jetbridge-batch5 || true)
printf 'OWNED_CONTAINERS=%s\n' "$containers"
listeners=$(ss -lntup | grep ':17898 ' || true)
printf 'OWNED_PROXY_LISTENERS=%s\n' "$listeners"
[[ -z "$dirs" && -z "$containers" && -z "$listeners" ]]
image=mcr.microsoft.com/playwright@sha256:6446946a1d9fd62d9ae501312a2d76a43ee688542b21622056a372959b65d63d
if docker image inspect "$image" >/dev/null 2>&1;then echo OWNED_NEW_IMAGE_REMAINS;exit 1;fi
printf 'NO_OWNED_REMOTE_RESOURCES\n'
