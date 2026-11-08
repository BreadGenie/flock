#!/usr/bin/env python3
"""Apply a dependent native patch chain, accepting any already-applied prefix."""
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parent.parent
target = root / "node_modules/mediasoup"
patches = sorted((root / "native/mediasoup").glob("*.patch"))
paths = set()
for patch in patches:
    for line in patch.read_text().splitlines():
        if not line.startswith(("--- a/", "+++ b/")):
            continue
        path = Path(line[6:].split("\t", 1)[0])
        if path.is_absolute() or ".." in path.parts:
            raise SystemExit(f"Unsafe native patch path: {path}")
        paths.add(path)


def apply(directory, patch, reverse=False):
    with patch.open("rb") as source:
        return subprocess.run(
            ["patch", "--batch", "--forward", "--silent", "--fuzz=0", "-p1", *(["-R"] if reverse else [])],
            cwd=directory, stdin=source, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        )


# Validate on a small source mirror before changing the installed dependency.
# Later patches may alter earlier hunks, so checking each reverse independently
# incorrectly rejects a fully patched tree.
for prefix in range(len(patches), -1, -1):
    with tempfile.TemporaryDirectory(prefix="native-patch-", dir=root / ".dev") as name:
        mirror = Path(name)
        for path in paths:
            if (target / path).exists():
                (mirror / path).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(target / path, mirror / path)
        if any(apply(mirror, patch, True).returncode for patch in reversed(patches[:prefix])):
            continue
        if any(apply(mirror, patch).returncode for patch in patches):
            continue
        for patch in patches[prefix:]:
            result = apply(target, patch)
            if result.returncode:
                raise SystemExit(result.stdout.decode())
        print(f"Native patch chain verified: {prefix} already applied, {len(patches) - prefix} applied")
        break
else:
    raise SystemExit("Native source does not match a valid patch-chain prefix; no source changed")
