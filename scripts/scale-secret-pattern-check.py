#!/usr/bin/env python3
"""Avoid printing any candidate secret value while auditing retained logs."""
from pathlib import Path
import re,sys,gzip
patterns=[r'"token"\s*:\s*"[A-Za-z0-9_-]{32,}"',r'Bearer\s+[A-Za-z0-9_-]{32,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'"credential"\s*:\s*"[^"\s]{12,}"']
found=[]
root=Path(sys.argv[1]) if len(sys.argv)>1 else Path('docs/scale-batch-2-artifacts')
for p in sorted([*root.rglob('*.log'),*root.rglob('*.log.gz')]):
 if p.name=='secret-pattern-check.log':continue
 text=gzip.open(p,'rt').read() if p.suffix=='.gz' else p.read_text()
 if any(re.search(pattern,text) for pattern in patterns):found.append(str(p))
for p in found:print('CANDIDATE_REQUIRES_REVIEW',p,'<REDACTED>')
print('SECRET_PATTERN_CHECK', 'REVIEW_REQUIRED' if found else 'NO_MATCHES')
sys.exit(bool(found))
