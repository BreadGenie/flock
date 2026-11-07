#!/usr/bin/env python3
"""Summarize retained read-only observations; no live state is touched."""
import datetime
import json
from pathlib import Path

root = Path('docs/batch-6b-artifacts')
summary = []
for name, label in [('reliability-46-spool-loop.log', 'Serial HTTP'),
                    ('reliability-46-spool-green.log', 'Ordered batch')]:
    lines = (root/name).read_text().splitlines()
    assert lines[-1] == 'EXIT=0', name
    rows = [json.loads(line.split(' ', 1)[1]) for line in lines
            if line.startswith('SPOOL_DELIVERY_OBSERVATION ')]
    lag = [row['at']/1000-datetime.datetime.fromisoformat(row['head']['window_end'])
           .replace(tzinfo=datetime.timezone.utc).timestamp() for row in rows if row['head']]
    summary.append(dict(label=label, log=name, samples=len(rows),
                        pending_max=max(row['pending'] for row in rows), head_lag_max_seconds=max(lag)))

figures = []
for key, title, unit in [('pending_max', 'Maximum pending checkpoints', ''),
                          ('head_lag_max_seconds', 'Maximum observed head age', ' s')]:
    maximum = max(row[key] for row in summary)
    bars = []
    for index, row in enumerate(summary):
        value = str(row[key]) if not unit else f'{row[key]:.2f}'
        y = 20+index*66
        bars.append(f'<text x="0" y="{y}" fill="var(--foreground)">{row["label"]}: {value}{unit}</text>'
                    f'<rect x="0" y="{y+10}" width="{row[key]/maximum*500:.2f}" height="22" rx="4" fill="var(--chart-{index+1})"/>')
    figures.append(f'<figure><figcaption>{title}</figcaption><svg role="img" aria-label="{title}" viewBox="0 0 520 140">{"".join(bars)}</svg></figure>')

html = '''<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:transparent;color:var(--foreground);font-family:var(--font-sans)}
figure{margin:0 0 12px}figcaption{font-weight:600;margin-bottom:8px}svg{display:block;width:100%;height:140px;font:16px var(--font-sans)}
p{font-size:13px;color:var(--muted-foreground);line-height:1.5;margin:8px 0}
</style></head><body>''' + ''.join(figures) + '''<p>Read-only spool observations during three direct/relay pairs before and after the fix.
The original loop failed two relay acceptance waits; the fixed loop passed all six cases.
Head age uses checkpoint window timestamps, which include whole-second rounding.</p></body></html>'''
Path('docs/batch-6b-meter-delivery.html').write_text(html)
print('METER_DELIVERY_SUMMARY', json.dumps(summary))
