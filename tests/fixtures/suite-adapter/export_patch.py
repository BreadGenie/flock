#!/usr/bin/env python3
"""Export reviewed fixture changes against exact READ-ONLY baseline hashes.
Run before verify_patch.py reconstructs a new fixture. Never writes to Suite.
"""
import argparse
import difflib
import hashlib
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[3]
def sha(data): return hashlib.sha256(data).hexdigest()
def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('suite',type=pathlib.Path);args=parser.parse_args()
    path=ROOT/'tests/fixtures/suite-adapter/suite-internal-adapter-baseline.json';manifest=json.loads(path.read_text())
    patch='';results={}
    for name,expected in sorted(manifest['files'].items()):
        source=args.suite/name
        if expected is None:
            if source.exists() or source.is_symlink():raise SystemExit('New path exists: '+name)
            before=b''
        else:
            before=source.read_bytes()
            if sha(before)!=expected:raise SystemExit('Baseline changed: '+name)
        after=(ROOT/'.dev/suite-adapter/verified'/name).read_bytes()
        patch+=''.join(difflib.unified_diff(before.decode().splitlines(True),after.decode().splitlines(True),fromfile='a/'+name if expected else '/dev/null',tofile='b/'+name))
        results[name]=sha(after)
    data=patch.encode();(ROOT/'tests/fixtures/suite-adapter/suite-internal-adapter.patch').write_bytes(data)
    manifest['result_sha256']=results;manifest['patch_sha256']=sha(data)
    path.write_text(json.dumps(manifest,indent=2)+'\n')
if __name__=='__main__':main()
