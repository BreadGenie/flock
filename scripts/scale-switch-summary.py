#!/usr/bin/env python3
"""Summarize retained switch observations with nearest-rank quantiles."""
from pathlib import Path
import math
import re

root = Path(__file__).resolve().parents[1] / 'docs/scale-batch-3-artifacts/fixups'
sets = {
    'Firefox before (completed only; 2 timeouts excluded)': ['before-firefox.log', 'before-firefox-trace.log'],
    'Chromium before': ['before-chromium.log'],
    'Firefox after': ['after-firefox.log'],
    'Chromium after': ['after-chromium.log'],
}
for label, files in sets.items():
    values = []
    for name in files:
        raw = re.sub(r'\x1b\[[0-9;]*m', '', (root / name).read_text())
        values.extend(map(int, re.findall(r'(?:QUIETER_)?SPEAKER_SWITCH_MS (\d+)', raw)))
    values.sort()
    assert len(values) >= 20, (label, len(values))
    print(f'{label}: n={len(values)} p50={values[math.ceil(len(values)*.50)-1]} '
          f'p95={values[math.ceil(len(values)*.95)-1]} max={max(values)} ms')
    print('RAW', values)
print('Firefox before: additionally 2 louder switches timed out at the 1000 ms assertion; exact tail unavailable.')
