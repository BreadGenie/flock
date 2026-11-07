#!/usr/bin/env python3
"""Keep raw observations distinct from missing/aborted qualification results."""
import gzip,json,math,re,statistics,os
from pathlib import Path
from collections import defaultdict,Counter
ROOT=Path('docs/scale-batch-5-artifacts')
def percentile(values,p):
    values=sorted(x for x in values if isinstance(x,(int,float)))
    return values[max(0,math.ceil(p*len(values))-1)] if values else None
def network(raw):
    result={}
    for line in raw.splitlines():
        if ':' not in line:continue
        name,values=line.split(':',1);columns=values.split()
        if len(columns)>=16:result[name.strip()]={'rx':int(columns[0]),'tx':int(columns[8])}
    return result

def summarize(path):
    opening=gzip.open if path.suffix=='.gz' else open
    meta={};ready={};paths=[];summary=None;workers={};samples=[];remote=[];errors=[];cleanup=[];profiles=[];raw_results=[];invalid=0;deadline_errors=0;queue_full=0;receiver_errors=Counter();sender_last={};startup_stops=[]
    with opening(path,'rt',errors='replace') as source:
        for raw in source:
            line=raw.rstrip('\n')
            for key in ('HOST','SHA','COMMAND','EXIT','REMOTE_EXIT'):
                if line.startswith(key+'='):meta[key]=line.split('=',1)[1]
            if not line.startswith('{') and any(marker in line for marker in ('NO_OWNED_PROBE_LISTENERS','OWNED_WORK_REMOVED','NOFILE_BEFORE=','NOFILE_AFTER=','net.core.rmem_max =','net.core.wmem_max =','OWNED_WORK=')):cleanup.append(line)
            if line.startswith('PUBLISHER_STATS '):
                try:
                    for publisher in json.loads(line.split(' ',1)[1]):
                        for source in publisher:
                            sender_last[source['producer']]={'publisher':source['publisher'],'producer':source['producer'],'stats':[{key:row[key] for key in ('kind','ssrc','framesPerSecond','frameWidth','frameHeight','active','encodingIndex','qualityLimitationReason','targetBitrate','totalPacketSendDelay') if key in row} for row in source['stats']]}
                except (ValueError,KeyError,TypeError):pass
            if line.startswith('PUBLISHER_ADMITTED '):profiles.append(int(line.split()[1]))
            if not line.startswith('{') and not line.startswith('COMMAND=') and any(marker in line for marker in ('PRESSURE_STOP','WORKER_RSS_STOP','exceeded pressure/deadline budget','native_udp_send_queue_full')):errors.append(line[:1500])
            if not line.startswith('{') and not line.startswith('COMMAND='):
                deadline_errors+=int('jetbridge_deadline_expired' in line)
                queue_full+=int('native_udp_send_queue_full' in line)
            if not line.startswith('{'):continue
            try:data=json.loads(line)
            except ValueError:invalid+=1;continue
            if not isinstance(data,dict):continue
            if 'remotePublisherStartupStop'in data:startup_stops.append(data['remotePublisherStartupStop'])
            if 'requested' in data:
                summary=data;raw_results.append(line)
            if 'receiver' in data and 'error' in data:receiver_errors[data['error']]+=1
            if 'receiver' in data and 'timings' in data:ready[data['receiver']]=data
            if 'producer' in data and 'holdPackets' in data:paths.append(data)
            if 'probeSupervisorPid' in data:samples.append(data)
            if data.get('remoteSample'):remote.append(data)
            health=data.get('workerHealth')
            if health:
                for worker in health['workers']:
                    key=(worker['index'],worker['pid'])
                    row=workers.setdefault(key,{'index':key[0],'pid':key[1],'cpu':[],'maxRssKiB':0,'peakParticipants':0,'peakTransports':0,'peakConsumers':0,'peakEndpointConsumers':0,'peakPipeTransports':0,'peakPipeProducers':0,'peakPipeConsumers':0,'endpointSocket':{'port':worker['port'],'drops':[],'receive':[],'send':[]},'pipeSockets':{}})
                    cpu=worker.get('cpu',{}).get('percent')
                    if cpu is not None:row['cpu'].append(cpu)
                    for target,value in [('maxRssKiB',worker.get('maxRssKiB')),('peakParticipants',worker.get('participants')),('peakTransports',worker.get('transports')),('peakConsumers',worker.get('consumers')),('peakEndpointConsumers',worker.get('endpointConsumers'))]:
                        if value is not None:row[target]=max(row[target],value)
                    pipe=worker.get('pipes',{})
                    for target,field in [('peakPipeTransports','transports'),('peakPipeProducers','producers'),('peakPipeConsumers','consumers')]:row[target]=max(row[target],pipe.get(field,0))
                    for field in ('drops','receive','send'):
                        value=worker['udp'].get(field)
                        if value is not None:row['endpointSocket'][field].append(value)
                    for socket in pipe.get('sockets',[]):
                        observed=row['pipeSockets'].setdefault(socket['port'],{'port':socket['port'],'drops':[],'receive':[],'send':[]})
                        for field in ('drops','receive','send'):
                            if socket.get(field) is not None:observed[field].append(socket[field])
    def socket_summary(row):
        return {'port':row['port'],'firstDrops':row['drops'][0] if row['drops'] else None,'lastDrops':row['drops'][-1] if row['drops'] else None,'maxDrops':max(row['drops']) if row['drops'] else None,'receiveGrants':sorted(set(row['receive'])),'sendGrants':sorted(set(row['send'])),'counterDecreased':any(b<a for a,b in zip(row['drops'],row['drops'][1:]))}
    for row in workers.values():
        cpu=row.pop('cpu');row['cpuSamples']=len(cpu);row['cpuMeanWholeRun']=statistics.mean(cpu) if cpu else None;row['cpuPeak']=max(cpu) if cpu else None
        row['endpointSocket']=socket_summary(row['endpointSocket']);row['pipeSockets']=[socket_summary(s) for s in row['pipeSockets'].values()]
    rates=[]
    for before,after in zip(samples,samples[1:]):
        elapsed=after['elapsedSeconds']-before['elapsedSeconds']
        a=network(before['network']['dev']).get('eth0');b=network(after['network']['dev']).get('eth0')
        if elapsed>0 and a and b:rates.append({'elapsedSeconds':after['elapsedSeconds'],'txMbps':8*(b['tx']-a['tx'])/elapsed/1e6,'rxMbps':8*(b['rx']-a['rx'])/elapsed/1e6})
    components=defaultdict(list)
    def category(proc):
        if proc['comm'].startswith('mediasoup'):return 'nativeWorkers'
        if 'chrome' in proc['comm']:return 'localPublisherBrowser'
        if 'tests/load/native-host.ts' in proc['args']:return 'gatewayAndLauncher'
        if 'tests/load/native-publisher.mjs' in proc['args']:return 'publisherAdapter'
        return 'otherOwned'
    for before,after in zip(samples,samples[1:]):
        elapsed=after['elapsedSeconds']-before['elapsedSeconds']
        if elapsed<=0:continue
        for field,fixed in [('ownedProcesses',None),('controlProcesses','control'),('databaseProcesses','database')]:
            previous={p['pid']:p for p in before[field]};totals=defaultdict(float)
            for proc in after[field]:
                old=previous.get(proc['pid'])
                if old:totals[fixed or category(proc)]+=100*max(0,proc['cpuTicks']-old['cpuTicks'])/os.sysconf('SC_CLK_TCK')/elapsed
            for name,value in totals.items():components[name].append(value)
    remote_cpu=[];remote_publisher_cpu=[]
    for before,after in zip(remote,remote[1:]):
        elapsed=after['monotonic']-before['monotonic']
        if elapsed<=0:continue
        a=before['stat'].split(') ',1)[1].split();b=after['stat'].split(') ',1)[1].split()
        remote_cpu.append(100*(int(b[11])+int(b[12])-int(a[11])-int(a[12]))/after['clockTicks']/elapsed)
        previous={p['pid']:p for p in before['publisherProcesses']}
        remote_publisher_cpu.append(sum(100*max(0,p['ticks']-previous[p['pid']]['ticks'])/after['clockTicks']/elapsed for p in after['publisherProcesses'] if p['pid'] in previous))
    component_summary={name:{'meanPercentOneCore':statistics.mean(values),'peakPercentOneCore':max(values),'lastThreePercentOneCore':values[-3:]} for name,values in components.items()}
    videos=[p for p in paths if p['kind']=='video']
    result={'artifact':str(path),'meta':meta,'rawSummaryLines':raw_results,'summary':summary,'ready':len(ready),'readyP95Ms':percentile([r['timings'].get('readyMs') for r in ready.values()],.95),'observedPaths':len(paths),'noHoldRTP':sum(p['holdPackets']<2 for p in paths) if paths else None,'videoHoldFramesBelow2':sum(p['holdFrames']<2 for p in videos) if videos else None,'encodedVideoFpsMedian':statistics.median(p['holdFps'] for p in videos) if videos else None,'workers':list(workers.values()),'devboxCpuPsiPeak':max((s['pressure']['cpu'] for s in samples),default=None),'devboxMemoryPsiPeak':max((s['pressure']['memory'] for s in samples),default=None),'devboxObservedSeconds':samples[-1]['elapsedSeconds'] if samples else None,'eth0TxPeakMbps':max((r['txMbps'] for r in rates),default=None),'eth0RxPeakMbps':max((r['rxMbps'] for r in rates),default=None),'supervisorStops':errors,'cleanupRawLines':cleanup,'invalidJsonLines':invalid,'receiverErrors':dict(receiver_errors),'senderLastObservations':list(sender_last.values()),'nativeDeadlineErrorLines':deadline_errors,'nativeQueueFullWarningLines':queue_full,'publisherLastAdmittedZeroBasedIndex':max(profiles,default=None),'publisherAdmittedCount':max(profiles)+1 if profiles else None,'remotePublisherStartupStops':startup_stops,'remoteSamples':len(remote),'devboxProcessCpu':component_summary,'remoteReceiverCpuPeakPercentOneCore':max(remote_cpu,default=None),'remotePublisherCpuPeakPercentOneCore':max(remote_publisher_cpu,default=None)}
    if summary is not None:assert summary['paths']==len(paths),(path,'raw path count mismatch')
    return result

if __name__=='__main__':
    import sys
    files=[Path(p) for p in sys.argv[1:]] if len(sys.argv)>1 else sorted(ROOT.glob('*grid-w*-p3-n*.log.gz'))+sorted(ROOT.glob('workload-*.log.gz'))
    results=[summarize(path) for path in files]
    for result in results:print(json.dumps(result,separators=(',',':')))
