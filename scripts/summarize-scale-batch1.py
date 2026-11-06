"""Summarize retained raw lines; never extrapolate an unfinished target."""
import json
from pathlib import Path
for path in sorted(Path('docs/scale-batch-1-artifacts').glob('webrtc-*.log')):
    rows={}; current=None
    for line in path.read_text().splitlines():
        if line.startswith('GENERATOR_RESOURCE '):
            r=json.loads(line.split(' ',1)[1]);current=r['n'];row=rows.setdefault(current,dict(n=current,joined=0))
            if 'memoryBytes' in r.get('cgroup',{}):row['generatorCgroupPeakBytes']=max(row.get('generatorCgroupPeakBytes',0),r['cgroup']['memoryBytes'])
            row['generatorPeakCpuPsiAvg10']=max(row.get('generatorPeakCpuPsiAvg10',0),r['pressure']['cpu'])
        elif line.startswith('{"probeSupervisorPid"') and current is not None:
            r=json.loads(line);row=rows[current]
            for key,comm in [('gatewayPeakRssKiB','MainThread'),('workerPeakRssKiB','mediasoup-worke')]:
                observed=[p['rssKiB'] for p in r.get('ownedProcesses',[]) if p['comm']==comm]
                if observed:row[key]=max([row.get(key,0)]+observed)
            for key,field in [('controlPeakRssKiB','controlProcesses'),('databasePeakRssKiB','databaseProcesses')]:
                if r.get(field):row[key]=max(row.get(key,0),sum(p['rssKiB'] for p in r[field]))
        elif line.startswith(('JOIN_PROGRESS ','BROWSER JOIN_PROGRESS ')):
            r=json.loads(line[line.index('{'):]);row=rows.setdefault(r['n'],dict(n=r['n']));row.update(joined=r['joined'],lastJoinProgress=r)
        elif line.startswith('WEBRTC_RESULT '):
            r=json.loads(line.split(' ',1)[1]);row=rows.setdefault(r['n'],dict(n=r['n']));row.update(joined=r['n'],join=r['joinIncludesGrantAndMediaMs'],mediaPass=r['pass'],invalidPaths=len(r['invalid']),sampleVideoFps=[p.get('intervalFps') for p in r['intervals'] if p['receiver']<3 and p['kind']=='video'],sampleAudioEnergy=[p['energy'] for p in r['intervals'] if p['receiver']<3 and p['kind']=='audio'])
        elif line.startswith('WEBRTC_FAILURE '):
            r=json.loads(line.split(' ',1)[1]);rows.setdefault(r['n'],dict(n=r['n'])).update(failure=r)
        elif line.startswith('ROW_N='):
            n,result=[int(x.split('=')[1]) for x in line.split()];rows.setdefault(n,dict(n=n))['exit']=result
    print(json.dumps(dict(artifact=str(path),rows=list(rows.values())),sort_keys=True))
