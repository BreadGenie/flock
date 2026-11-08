#!/usr/bin/env python3
"""Render the retained paired public-admission replay without touching live state."""
import json
from pathlib import Path

root=Path('docs/batch-6b-artifacts')
def result(name):
    line=next(line for line in (root/name).read_text().splitlines() if 'CLEANUP_ADMISSION_PROOF ' in line)
    return json.loads(line.split('CLEANUP_ADMISSION_PROOF ',1)[1])
before=result('reliability-49-cleanup-contention-red.log')
after=result('reliability-49-cleanup-final-green.log')
assert before['timedOut'] and after['joined'] and before['releaseDelayMs']==after['releaseDelayMs']==75
value=after['elapsedMs']/1000
html='''<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:transparent;color:var(--foreground);font-family:var(--font-sans)}
figure{margin:0}figcaption{font-weight:600;margin-bottom:8px}svg{width:100%;height:170px;display:block;font:16px var(--font-sans)}
p{color:var(--muted-foreground);font-size:13px;line-height:1.5;margin:8px 0}
</style></head><body><figure><figcaption>Independent admission during connection cleanup</figcaption>
<svg viewBox="0 0 640 150" role="img" aria-label="Unbounded cleanup timed out at three seconds; bounded cleanup joined in VALUE seconds">
<text x="0" y="24" fill="var(--foreground)">Unbounded: timed out at 3 seconds</text>
<rect x="0" y="36" width="620" height="24" rx="4" fill="var(--chart-1)"/>
<text x="0" y="98" fill="var(--foreground)">Bounded: joined in VALUE seconds</text>
<rect x="0" y="110" width="WIDTH" height="24" rx="4" fill="var(--chart-2)"/>
</svg></figure><p>One paired replay: 48 connections, a bounded 75-ms release cost, and real control transactions.
The baseline bar ends at its timeout; it is not a measured successful admission time.
The three-second admission limit and shutdown acknowledgement barrier are unchanged.</p></body></html>'''
html=html.replace('VALUE',f'{value:.3f}').replace('WIDTH',f'{value/3*620:.2f}')
Path('docs/batch-6b-cleanup-admission.html').write_text(html)
print('CLEANUP_ADMISSION_SUMMARY',json.dumps(dict(before=before,after=after)))
