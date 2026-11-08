#!/usr/bin/env python3
"""Retain exact provenance and signal lines, including every non-ok TAP name."""
from pathlib import Path
import json,re,subprocess
root=Path('docs/batch-6a-artifacts')
ansi=re.compile(r'\x1b\[[0-9;]*m')
records=[]
for path in sorted(root.rglob('*.log')):
    lines=ansi.sub('',path.read_text(errors='replace')).splitlines()
    meta={}
    for line in lines:
        if any(line.startswith(k+'=') for k in ('HOST','SHA','COMMAND','EXIT')):
            k,v=line.split('=',1);meta[k]=v
    signal=[l for l in lines if re.search(r'^# (tests|pass|fail|cancelled|skipped|duration_ms) |\b\d+ (passed|failed|skipped)\b|^\s*not ok |^# Interrupted|failureType:|Expected:|Received:|COLD_ADMISSION|POST_REPAIR_PAUSE_PROOF|SHORT_PAUSE_PROOF|PIN_|THUMBNAIL_|BASE_ONLY_|RENEWAL_.*PROOF|SDK_STORM|detection/repair ms|keyframe/recreate/first media ms|give-up/observed ms|RECOVERY_PHASE_SUMMARY|RECEIVE_PHASE_PROOF|SENDER_PHASE_PROOF|LAYER_CONTINUITY|SENDER_LAYER_PROOF|MEDIA_PROGRESS_WINDOW|NATIVE_CONTROL_LOOP|PIPE_POSITIVE_WINDOW|SECRET_PATTERN_CHECK|HEALTH_SIGNALING_|KEYFRAME_OVERLAP_|SPEAKER_TIMING_|CONTINUITY_CAUSAL_PROOF|DEBUG-B6A-VP8',l)]
    records.append(dict(log=str(path),**meta,rawResultLines=signal))
report=dict(reportHead=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),records=records)
(root/'index.json').write_text(json.dumps(report,indent=2)+'\n')
md=['# Batch 6a raw result index','',f'Report HEAD: {report["reportHead"]}. Focused dirty-parent runs are explained in ../batch-6a-evidence.md.','']
for r in records:
    # Raw log/JSON retain exact bytes; Markdown trims display-only trailing space.
    md+=['## '+r['log'],'','```text']+[k+'='+r.get(k,'MISSING').rstrip() for k in ('HOST','SHA','COMMAND','EXIT')]+[l.rstrip() for l in r['rawResultLines']]+['```','']
(root/'index.md').write_text('\n'.join(md))
print(json.dumps(dict(head=report['reportHead'],logs=len(records),incomplete=[r['log'] for r in records if 'EXIT' not in r])))
