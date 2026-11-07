#!/usr/bin/env bash
set -euo pipefail
./scripts/scale-batch-3-cleanup-check.sh
date -u +%Y-%m-%dT%H:%M:%SZ
git branch --show-current
git rev-parse HEAD
git status --short
printf "COMMAND: git log --format='%%h %%(trailers:key=Co-Authored-By)' main..HEAD\n"
git log --format='%h %(trailers:key=Co-Authored-By)' main..HEAD
python3 - <<'PY'
import subprocess
trailers=subprocess.check_output(['git','log','--format=%(trailers:key=Co-Authored-By)','main..HEAD'],text=True)
assert not trailers.strip(),trailers
print('NO_CO_AUTHOR_TRAILERS')
PY
git diff --exit-code HEAD -- packages tests tools native playwright.fault.config.ts
git rev-parse main
git merge-base main HEAD
python3 scripts/scale-batch-3-execution-summary.py
