#!/usr/bin/env bash
# Capture exact command, provenance, raw output and status without a pipe masking failures.
set -uo pipefail
out=$1; shift
mkdir -p "$(dirname "$out")"
{ printf 'HOST='; hostname; printf 'SHA='; git rev-parse HEAD; printf 'COMMAND='; printf '%q ' "$@"; printf '\n'; } > "$out"
"$@" >> "$out" 2>&1
status=$?
printf '\nEXIT=%s\n' "$status" >> "$out"
exit "$status"
