#!/usr/bin/env python3
"""Index actual retained commands/results; never convert missing exits to passes."""
from pathlib import Path
import re,hashlib,subprocess
root=Path('docs/batch-6b-artifacts')
out=Path('docs/batch-6b-evidence.md')
head=Path('docs/batch-6b-evidence-intro.md').read_text()
lines=[head,'\n## Retained raw results\n','Each linked log retains its exact command, invocation SHA, output and exit. Early diagnostic runs used a working tree based on the logged SHA; those headers do not claim a clean checkout. Logical implementation commits identify the final source. Missing exits mean incomplete runs, never success.\n']
for p in sorted(root.rglob('*.log')):
 s=p.read_text(errors='replace');clean=re.sub(r'\x1b\[[0-9;]*m','',s)
 meta=[l for l in clean.splitlines() if l.startswith(('SHA=','COMMAND=','EXIT='))]
 results=[l for l in clean.splitlines() if l.startswith(('CLEANUP_ADMISSION_PROOF ', '# CLEANUP_ADMISSION_PROOF ', 'CLEANUP_ADMISSION_SUMMARY ', 'RECOVERY_PROOF ', 'METER_DELIVERY_SUMMARY ', 'METER_BATCH_CUSTODY ', 'GATEWAY_CLOSE_BARRIER ', 'FIXTURE_FAILED_START_CLEANUP ', 'DECODE_FAULT_PROOF ', 'HEALTH_SIGNALING_PROOF ', 'COLD_CAMERA_PROOF ', 'FINAL_HEALTHY_NATIVE ', 'PUBLICATION_WIRE_READY ', 'PUBLICATION_WIRE_PROOF ', 'PUBLICATION_WIRE_FAILURE ', '# tests ', '# pass ', '# fail ', '# cancelled ', '# skipped ', 'METER_RECONCILIATION ','METER_QUIET_REPAIRS ','RESTART=','ℹ tests','ℹ pass','ℹ fail','ℹ cancelled','ℹ skipped','FULL_SPOOL_REAL_CONTROL','Browser gate refused','Dev stack stopped')) or re.search(r'^\s*\d+ (?:passed|failed|skipped)|^=+ .*\d+ passed|^not ok |^FAILED |^ERROR |^\s*\d+\).*tests/|^\s+-\s+\d+.*tests/|^SKIPPED |^\s*(?:Expected|Received):',l)]
 lines += [f'\n### [{p.name}]({p.relative_to("docs")})\n','```text',*meta,*results,'```',f'SHA-256: `{hashlib.sha256(p.read_bytes()).hexdigest()}`\n']
lines+=['\n## Commit attribution\n','```text',"$ git log --format='%h %(trailers:key=Co-Authored-By)' main..HEAD",subprocess.check_output(['git','log',"--format=%h %(trailers:key=Co-Authored-By)",'main..HEAD'],text=True).rstrip(),'```','No co-author trailers are present in this output.']
out.write_text('\n'.join(lines)+'\n')
