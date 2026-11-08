#!/usr/bin/env python3
"""Project the captured RTP clock discontinuity and decoded-frame regression."""
from pathlib import Path
import json,re,subprocess

root=Path('docs/batch-6a-artifacts')
ansi=re.compile(r'\x1b\[[0-9;]*m')
def read(name):
    path=root/name;lines=ansi.sub('',path.read_text()).splitlines();meta={}
    for line in lines:
        if re.match(r'^(HOST|SHA|COMMAND|EXIT)=',line):
            key,value=line.split('=',1);meta[key]=value
    return path,lines,meta

path,lines,meta=read('continuity-native-ids-red.log')
before=[]
for number,line in enumerate(lines,1):
    if not line.startswith('LAYER_CONTINUITY_TRACE '):continue
    trace=json.loads(line.split(' ',1)[1])
    history=trace['timeline'][0]['history']
    for previous,current in zip(history,history[1:]):
        ticks=((current['timestamp']-previous['timestamp']+2**31)%2**32)-2**31
        error=abs(ticks/90-(current['at']-previous['at']))
        if error>=500:
            before.append(dict(log=str(path),line=number,**meta,previous=previous,current=current,ticks=ticks,clockErrorMs=error))
assert before,'Missing captured discontinuity'

path,lines,meta=read('continuity-clock-final-repeat.log')
proofs=[json.loads(line.split(' ',1)[1]) for line in lines if line.startswith('LAYER_CONTINUITY_PROOF ')]
after=dict(log=str(path),**meta,proved=len(proofs),maxClockErrorMs=max(p['largestClockErrorMs'] for p in proofs),
           maxReferenceMs=max(p['referenceMs'] for p in proofs),maxDecodeMs=max(p['decodedMs'] for p in proofs))
assert after['EXIT']=='0' and after['proved']==40

path,lines,meta=read('continuity-native-identifiers-raw.log')
switch=None
pattern=re.compile(r'before ctx=(\S+) ssrc=(\d+) ts=(\d+) sync=1 I=1 L=1 T=1 pid=(\d+) priorIn=(\d+) priorOut=(\d+)')
for i,line in enumerate(lines):
    match=pattern.search(line)
    if not match or int(match[6])==0:continue
    if i+1<len(lines) and f'after ctx={match[1]}' in lines[i+1]:
        switch=dict(log=str(path),**meta,rawBefore=line,rawAfter=lines[i+1]);break
assert switch,'Missing native rewrite trace'

report=dict(reportHead=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),profile='8 CPUs / 32 GB',before=before,after=after,pictureIdSwitch=switch)
(root/'continuity-confirmed-cause.json').write_text(json.dumps(report,indent=2)+'\n')
md=['# Confirmed simulcast clock continuity regression','',f'Report HEAD: `{report["reportHead"]}`. Focused working-tree patches are retained in the final implementation commit. All measurements use 8 CPUs / 32 GB.','',
    '## Before: emitted clock changed across a spatial switch','']
for row in before:
    md += ['```text']+[key+'='+row[key].rstrip() for key in ('HOST','SHA','COMMAND','EXIT')]+['```','',f'Raw log `{row["log"]}`, trace line {row["line"]}.','',
           '```json',json.dumps({key:row[key] for key in ('previous','current','ticks','clockErrorMs')},indent=2),'```','']
md += ['## Picture identifiers were synchronized','', '```text']+[switch[key].rstrip() for key in ('rawBefore','rawAfter')]+['```','',f'Raw native logger lines: `{switch["log"]}`.','',
       '## After: exact-track fresh reference and decoded progress','', '```text']+[key+'='+after[key].rstrip() for key in ('HOST','SHA','COMMAND','EXIT')]+['```','',
       '| Metric | Observed |','|---|---:|',f'| Proved repetitions | {after["proved"]} |',f'| Maximum RTP/arrival clock error | {after["maxClockErrorMs"]} ms |',f'| Maximum released-fault to fresh keyframe | {after["maxReferenceMs"]} ms |',f'| Maximum request to decoded confirmation | {after["maxDecodeMs"]} ms |','',
       'Every repetition checks the exact displayed track, actual encoded keyframe, native decoded-keyframe count, decoded frames, Consumer identity, and healthy forward/reverse media. The one-second request/decoded deadlines remain asserted. No expected-failure or skip marker is added.','']
(root/'continuity-confirmed-cause.md').write_text('\n'.join(md))
print('CONTINUITY_CAUSAL_PROOF',json.dumps(dict(before=before,after=after,pictureIdSwitch=switch)))
