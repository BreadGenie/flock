"""Retain byte-identical evidence, compress large logs, index provenance."""
import gzip
import hashlib
import json
import re
import subprocess
from pathlib import Path

root = Path('docs/scale-batch-3-artifacts')
entries = []
for path in sorted(root.glob('*.log')):
    if path.name in ('registration.log', 'final-git.log'):
        continue  # These describe the index/final commit and cannot index themselves.
    raw = path.read_bytes()
    text = raw.decode()
    stored = path
    if len(raw) > 1_000_000:
        stored = path.with_suffix('.log.gz')
        if not stored.exists() or gzip.decompress(stored.read_bytes()) != raw:
            stored.write_bytes(gzip.compress(raw, mtime=0))
        assert gzip.decompress(stored.read_bytes()) == raw
    def header(key):
        values = re.findall(r'^' + key + r'=(.*)$', text, re.M)
        return values if key == 'EXIT' else (values[0] if values else None)
    entries.append(dict(raw=path.name, stored=stored.name, bytes=len(raw),
                        rawSha256=hashlib.sha256(raw).hexdigest(),
                        storedSha256=hashlib.sha256(stored.read_bytes()).hexdigest(),
                        host=header('HOST'), sha=header('SHA'),
                        command=header('COMMAND'), exits=header('EXIT')))
index = root / 'manifest.json'
index.write_text(json.dumps(dict(sourceHead=subprocess.check_output(
    ['git', 'rev-parse', 'HEAD'], text=True).strip(), artifacts=entries), indent=2) + '\n')
print('INDEX', index, 'LOGS', len(entries))
print('RAW_BYTES', sum(e['bytes'] for e in entries))
print('STORED_BYTES', sum((root / e['stored']).stat().st_size for e in entries))
print('MISSING_PROVENANCE', [e['raw'] for e in entries if not all(
    (e['host'], e['sha'], e['command'], e['exits']))])
