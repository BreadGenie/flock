"""Trusted cumulative checkpoints, serialized with authority operations.
No commit or external I/O in callbacks. Quantities retain exact integer octets or eligible connected milliseconds.
"""
import re
from datetime import datetime, timedelta
from decimal import Decimal
import json
import frappe
from frappe.utils import get_datetime
from jetbridge_control.authority.operations import ControlError, canonical, digest, execute, insert, lock as lock_project


def _append_checkpoint_document(kind, name, **fields):
    """Insert validated internal checkpoint rows, without generic Desk lifecycle.

    These five schemas have no creation hooks. All scope, authority, immutability,
    identity and counter validation is performed by accept/execute under the
    Project lock. db_insert still supplies audit fields and enforces unique keys;
    it neither ignores duplicates nor commits. Public revision/receipt creation
    continues through the ordinary document API.
    """
    if kind not in ('Usage Generation', 'Usage Sequence', 'Usage Ledger Entry', 'Operation', 'Outbox'):
        raise ValueError('unsupported_checkpoint_document')
    doc = frappe.get_doc(dict(doctype=kind, name=name, **fields))
    doc.db_insert()
    return doc


def uint(value):
    if not isinstance(value,str) or not re.fullmatch(r'0|[1-9][0-9]{0,19}',value):
        raise ControlError('invalid_counter')
    if int(value)>2**64-1: raise ControlError('invalid_counter')
    return int(value)


def _period(value):
    if not isinstance(value,str) or not re.fullmatch(r'[0-9]{4}-(0[1-9]|1[0-2])',value): raise ControlError('invalid_period')
    return value


def _duration_observations(b, start, end):
    # Legacy checkpoints retain the one-second bound. Coalesced checkpoints
    # carry every native observation endpoint, including both window bounds.
    observations=b.get('observations')
    if observations is None:
        if end-start>timedelta(seconds=1): raise ControlError('unbounded_liveness')
        return
    if not isinstance(observations,list) or not 2<=len(observations)<=32 or end-start>timedelta(seconds=10):
        raise ControlError('unbounded_liveness')
    try: points=[get_datetime(p) for p in observations]
    except (TypeError,ValueError): raise ControlError('unbounded_liveness')
    if points[0]!=start or points[-1]!=end or any(not timedelta(0)<hi-lo<=timedelta(seconds=1) for lo,hi in zip(points,points[1:])):
        raise ControlError('unbounded_liveness')


def _seals(project,period):
    return frappe.get_all('Usage Revision',filters=dict(project=project,period=period,sealed=1),fields=['payload'])


def _checkpoint_values(b):
    for field in ('project','connection','source_id','boot_id','execution_generation'):
        value=b.get(field)
        if not isinstance(value,str) or not 1<=len(value)<=140:
            raise ControlError('invalid_request')
    gid=digest([b['project'],b['source_id'],b['boot_id'],b['execution_generation'],b['leg_type']])
    seq=uint(b['sequence']); total=uint(b['cumulative'])
    if seq==0 or b['leg_type'] not in ('direct','turn','duration','caption','transcription','recording'): raise ControlError('invalid_counter')
    return gid,seq,total


class _BatchVersions:
    """One held Project lock, with the same final per-operation version count.

    Nothing outside this transaction can observe intermediate version writes.
    All other execute callers retain their ordinary lock/write implementation.
    """
    def __init__(self, project):
        self.project=project; self.version=None; self.advances=0; self.operations=None

    def lock(self, project):
        if project!=self.project: raise ValueError('mixed_project_transaction')
        if self.version is None: self.version=lock_project(project)
        return self.version

    def prepare_operations(self, checkpoints):
        # The held Project lock serializes all operation writers. Locking reads
        # still matter if authentication established an older DB read view.
        names=[]
        for checkpoint in checkpoints:
            try: gid,_,_=_checkpoint_values(checkpoint)
            except (ControlError,KeyError,TypeError,ValueError): continue
            names.append(digest([self.project,'usage-'+digest([gid,checkpoint['sequence']])]))
        names=list(dict.fromkeys(names)); self.operations={}
        if names:
            marks=','.join(['%s']*len(names))
            for row in frappe.db.sql(f"SELECT name,request_digest,result FROM `tabOperation` WHERE name IN ({marks}) FOR UPDATE",tuple(names),as_dict=True):
                self.operations[row.name]=[row]

    def operation(self, identity):
        if self.operations is None: raise ValueError('unprepared_operation_projection')
        return self.operations.get(identity,[])

    def remember_operation(self, identity, fields):
        self.operations[identity]=[frappe._dict(request_digest=fields['request_digest'],result=fields['result'])]

    def advance(self, project):
        if project!=self.project or self.version is None: raise ValueError('unlocked_project_transaction')
        self.version+=1; self.advances+=1

    def flush(self):
        if self.advances: frappe.db.set_value('Project',self.project,'resource_version',self.version)


def _prefetch(checkpoints, cache):
    """Bounded, request-local reads under the already held Project lock.

    Malformed later checkpoints are left to ordered validation. Missing rows
    fall through to the existing scope checks; no metadata is shared by requests.
    """
    candidates=[]; gids=[]
    for b in checkpoints:
        try: gid,_,_=_checkpoint_values(b)
        except (ControlError,KeyError,TypeError,ValueError): continue
        candidates.append(b); gids.append(gid)
    gids=list(dict.fromkeys(gids)); names=list({b['connection'] for b in candidates})
    def rows(kind, names, fields):
        return frappe.get_all(kind,filters=dict(name=['in',names]),fields=fields) if names else []
    connections={r.name:r for r in rows('Connection Intent',names,['name','project','session','generation','expires_at'])}
    for name,row in connections.items(): cache[('connection',name)]=row
    for row in rows('Session',list({c.session for c in connections.values()}),['name','project']): cache[('session',row.name)]=row
    assignments={(connections[b['connection']].session,b['execution_generation']):digest([b['project'],connections[b['connection']].session,b['execution_generation']]) for b in candidates if b['connection'] in connections}
    found={r.name for r in rows('Execution Assignment',list(assignments.values()),['name'])}
    for key,name in assignments.items(): cache[('assignment',*key)]=name in found
    for gid in gids: cache[('generation',gid)]=False; cache[('previous',gid)]=[]
    for row in rows('Usage Generation',gids,['name','connection','session']):
        cache[('generation',row.name)]=True; cache[('generation_doc',row.name)]=row
    if gids:
        marks=','.join(['%s']*len(gids))
        previous=frappe.db.sql(f"""SELECT usage_generation,sequence,cumulative,window_end,disposition,reason FROM (
            SELECT usage_generation,sequence,cumulative,window_end,disposition,reason,
             ROW_NUMBER() OVER (PARTITION BY usage_generation ORDER BY CAST(sequence AS UNSIGNED) DESC) AS position
            FROM `tabUsage Ledger Entry` WHERE usage_generation IN ({marks})
           ) AS ranked WHERE position=1""",tuple(gids),as_dict=True)
        for row in previous: cache[('previous',row.usage_generation)]=[row]
    for name in names: cache[('quarantine',name)]=[]
    if names:
        for row in frappe.get_all('Usage Quarantine Receipt',filters=dict(project=checkpoints[0]['project'],connection=['in',names]),fields=['connection','payload']):
            cache[('quarantine',row.connection)].append(row)

    intervals=[]
    for b in candidates:
        if b['leg_type']!='duration': continue
        try:
            start,end=get_datetime(b['window_start']),get_datetime(b['window_end'])
            if start<=end:
                _duration_observations(b,start,end)
                intervals.append((start,end,b['connection']))
        except (ControlError,KeyError,TypeError,ValueError): continue
    if intervals:
        try: lo=min(i[0] for i in intervals); hi=max(i[1] for i in intervals)
        except TypeError: return
        # Sparse historical windows retain the original narrow per-row reads.
        if hi-lo<=timedelta(seconds=60):
            connections=list({i[2] for i in intervals})
            for connection in connections: cache[('intervals',connection)]=[]
            for row in frappe.get_all('Usage Ledger Entry',filters=dict(project=checkpoints[0]['project'],connection=['in',connections],leg_type='duration',disposition='measured',window_start=['<',hi],window_end=['>',lo]),fields=['connection','window_start','window_end']):
                cache[('intervals',row.connection)].append(row)


def accept(b, cache=None, persist=None, versions=None):
    # Request-local projections live only while this batch holds the Project
    # lock. Never share them between requests or across a rejected savepoint.
    cache = {} if cache is None else cache
    def cached(key, load):
        if key not in cache: cache[key] = load()
        return cache[key]
    write = persist or _append_checkpoint_document
    project=b['project']; gid,seq,total=_checkpoint_values(b)
    unit={'duration':'connected_milliseconds','caption':'caption_audio_samples','transcription':'transcription_audio_samples','recording':'recording_milliseconds'}.get(b['leg_type'],'inner_transport_octets')
    def apply():
        start,end=get_datetime(b['window_start']),get_datetime(b['window_end'])
        if end<start or start.strftime('%Y-%m')!=end.strftime('%Y-%m'): raise ControlError('ambiguous_window')
        period=end.strftime('%Y-%m')
        duration=b['leg_type']=='duration'
        if duration: _duration_observations(b,start,end)
        connection=cached(('connection',b['connection']),lambda:frappe.get_doc('Connection Intent',b['connection']))
        session=cached(('session',connection.session),lambda:frappe.get_doc('Session',connection.session))
        assignment=cached(('assignment',connection.session,b['execution_generation']),lambda:frappe.db.exists('Execution Assignment',digest([project,connection.session,b['execution_generation']])))
        if connection.project!=project or connection.generation!=b['execution_generation'] or not assignment or session.project!=project:
            raise ControlError('scope_mismatch')
        if end>get_datetime(connection.expires_at): raise ControlError('outside_authority')
        if cached(('generation',gid),lambda:frappe.db.exists('Usage Generation',gid)):
            g=cached(('generation_doc',gid),lambda:frappe.get_doc('Usage Generation',gid))
            if g.connection!=connection.name or g.session!=session.name: raise ControlError('scope_mismatch')
        else:
            generation=write('Usage Generation',gid,project=project,session=session.name,connection=connection.name,source_id=b['source_id'],boot_id=b['boot_id'],execution_generation=b['execution_generation'],leg_type=b['leg_type'])
            cache[('generation',gid)]=True
            cache[('generation_doc',gid)]=generation
            cache[('previous',gid)]=[]
        rows=cached(('previous',gid),lambda:frappe.db.sql("""SELECT sequence,cumulative,window_end,disposition,reason FROM `tabUsage Ledger Entry`
            WHERE usage_generation=%s ORDER BY CAST(sequence AS UNSIGNED) DESC LIMIT 1""", (gid,), as_dict=True))
        previous=rows[0] if rows else None
        quantity=total
        if previous:
            if previous.disposition=='waived' and previous.reason in ('gateway_restart','unprovable_close_tail'):
                raise ControlError('source_closed')
            if seq<int(previous.sequence): quantity=0
            elif total<int(previous.cumulative): raise ControlError('counter_reset_requires_generation')
            else:
                quantity=total-int(previous.cumulative)
                if end<get_datetime(previous.window_end): raise ControlError('reversed_window')
        if duration:
            # Serialized by Project: union all established transport/reconnect
            # intervals for this logical Participant Connection, across sources.
            intervals=cache.get(('intervals',connection.name))
            if intervals is None:
                intervals=frappe.get_all('Usage Ledger Entry',filters=dict(project=project,connection=connection.name,leg_type='duration',disposition='measured',window_start=['<',end],window_end=['>',start]),fields=['window_start','window_end'])
            intervals=[*intervals,*cache.get(('pending_intervals',connection.name),[])]
            covered=sorted((max(start,get_datetime(r.window_start)),min(end,get_datetime(r.window_end))) for r in intervals if get_datetime(r.window_start)<end and get_datetime(r.window_end)>start)
            cursor=start; quantity=0
            for lo,hi in covered:
                if lo>cursor: quantity+=(lo-cursor)//timedelta(milliseconds=1)
                cursor=max(cursor,hi)
            quantity+=max(0,(end-cursor)//timedelta(milliseconds=1))
        # A quarantined prefix is unprovable forever, including later cumulative
        # checkpoints. Use it only as an exclusion floor, never as ledger usage.
        quarantined=cached(('quarantine',connection.name),lambda:frappe.get_all('Usage Quarantine Receipt',filters=dict(project=project,connection=connection.name),fields=['payload']))
        floors=[json.loads(r.payload) for r in quarantined]
        floors=[r for r in floors if digest([r['project'],r['source_id'],r['boot_id'],r['execution_generation'],r['leg_type']])==gid]
        if floors:
            floor_sequence=max(int(r['sequence']) for r in floors)
            floor_cumulative=max(int(r['cumulative']) for r in floors)
            if seq<floor_sequence: quantity=0
            elif total<floor_cumulative: raise ControlError('counter_reset_requires_generation')
            else: quantity=min(quantity,total-floor_cumulative)
        waived=b.get('waived',False) or bool(cached(('seals',period),lambda:_seals(project,period)))
        reason=b.get('reason','unprovable_tail') if b.get('waived') else 'late_after_seal' if waived else ''
        if waived: quantity=0
        identity=digest([gid,b['sequence']])
        write('Usage Sequence',identity,generation=gid,sequence=b['sequence'],request_digest=digest(b))
        write('Usage Ledger Entry',identity,project=project,session=session.name,connection=connection.name,leg_type=b['leg_type'],execution_generation=b['execution_generation'],usage_generation=gid,sequence=b['sequence'],quantity=str(quantity),cumulative=b['cumulative'],unit=unit,window_start=start,window_end=end,period=period,disposition='waived' if waived else 'measured',reason=reason)
        if not previous or seq>int(previous.sequence):
            cache[('previous',gid)]=[frappe._dict(sequence=b['sequence'],cumulative=b['cumulative'],window_end=end,disposition='waived' if waived else 'measured',reason=reason)]
        return dict(accepted=True,entry=identity,quantity=str(quantity),disposition='waived' if waived else 'measured')
    return execute(project,'usage-'+digest([gid,b['sequence']]),dict(kind='usage_checkpoint',payload=b),None,apply,persist=write,versions=versions)


def revision(b, seal=False):
    project=b['project']; period=_period(b['period'])
    def apply():
        from jetbridge_control.metering.quarantine import visible
        quarantines=visible(project,period=period)
        seals=_seals(project,period)
        if seals:
            result=json.loads(seals[0].payload)
            captured={r['receipt'] for r in result.get('quarantine_receipts',[])}
            appended=[r for r in quarantines if r['receipt'] not in captured]
            if appended: result['quarantine_appendix']=dict(sealed_revision=result['revision'],receipts=appended,quantity='0')
            return result
        rows=frappe.get_all('Usage Ledger Entry',filters=dict(project=project,period=period),fields=['name','quantity','disposition','unit'])
        quantity=sum(int(r.quantity) for r in rows if r.unit=='inner_transport_octets')
        milliseconds=sum(int(r.quantity) for r in rows if r.unit=='connected_milliseconds')
        result=dict(project=project,period=period,quantity=str(quantity),waived_records=sum(r.disposition=='waived' for r in rows),sealed=seal,tariff='synthetic-v1',synthetic_amount=str(Decimal(quantity)*Decimal('0.000000003')),entries=sorted(r.name for r in rows))
        if quarantines: result['quarantine_receipts']=quarantines
        result['connected_milliseconds']=str(milliseconds)
        caption_samples=sum(int(r.quantity) for r in rows if r.unit=='caption_audio_samples')
        result['caption_audio_samples']=str(caption_samples)
        transcription_samples=sum(int(r.quantity) for r in rows if r.unit=='transcription_audio_samples')
        if transcription_samples:
            result['transcription_audio_samples']=str(transcription_samples)
        result['commercial_units']=dict(caption_audio_seconds=format(Decimal(caption_samples)/Decimal(24000),'f'),outbound_gb=format(Decimal(quantity)/Decimal(10**9),'f'),connection_minutes=format(Decimal(milliseconds)/Decimal(60000),'f'))
        recording_ms=sum(int(r.quantity) for r in rows if r.unit=='recording_milliseconds')
        if recording_ms:
            result['recording_milliseconds']=str(recording_ms)
            result['commercial_units']['recording_seconds']=format(Decimal(recording_ms)/Decimal(1000),'f')
        if transcription_samples:
            result['commercial_units']['transcription_audio_seconds']=format(Decimal(transcription_samples)/Decimal(24000),'f')
        result['revision']=digest(result)
        insert('Usage Revision',digest([project,period,b['operation_id']]),project=project,period=period,sealed=int(seal),payload=canonical(result))
        return result
    return execute(project,b['operation_id'],dict(kind='usage_seal' if seal else 'usage_revision',payload=b),None,apply)


def dispatch(method,b):
    if method=='usage-retirement': return retirement(b)
    if method=='usage-evidence': return evidence(b)
    if method=='usage-checkpoint': return accept(b)
    if method=='usage-checkpoints': return accept_batch(b)
    return revision(b,seal=method=='usage-seal')


def accept_batch(b):
    """Accept an ordered prefix, with unchanged per-checkpoint custody rules.

    The WSGI boundary commits this prefix before returning any acknowledgement.
    No later checkpoint is attempted after a rejection, including quarantine.
    Keep one Project per request so transactions cannot acquire Project locks
    in conflicting orders across concurrent gateway deliveries.
    """
    checkpoints=b.get('checkpoints')
    if (not isinstance(checkpoints,list) or not 1<=len(checkpoints)<=128 or
        any(not isinstance(row,dict) or not isinstance(row.get('project'),str) for row in checkpoints) or
        len({row['project'] for row in checkpoints})!=1):
        raise ControlError('invalid_request')
    results=[]; cache={}; pending={}; versions=_BatchVersions(checkpoints[0]['project'])
    try:
        _checkpoint_values(checkpoints[0])
        versions.lock(checkpoints[0]['project'])
    except ControlError as error:
        return dict(results=[],error=dict(code=error.code))
    versions.prepare_operations(checkpoints)
    _prefetch(checkpoints,cache)
    def write(kind, name, **fields):
        # Generations exist before validating later rows. Operations are visible
        # immediately through the locked request-local projection, including
        # changed-payload duplicates; their storage is grouped at finish().
        if kind=='Usage Generation':
            return _append_checkpoint_document(kind,name,**fields)
        doc=frappe.get_doc(dict(doctype=kind,name=name,**fields))
        doc.creation=doc.modified=frappe.utils.now()
        doc.owner=doc.modified_by=frappe.session.user
        pending.setdefault(kind,[]).append(doc.get_valid_dict(convert_dates_to_str=True,ignore_virtual=True))
        if kind=='Operation': versions.remember_operation(name,fields)
        if kind=='Usage Ledger Entry' and fields['leg_type']=='duration' and fields['disposition']=='measured':
            cache.setdefault(('pending_intervals',fields['connection']),[]).append(frappe._dict(window_start=fields['window_start'],window_end=fields['window_end']))
        return doc
    def finish(error=None):
        # All rows are still in the same transaction as their Operation. A bulk
        # insert/storage failure aborts the HTTP request; no receipt escapes.
        for kind,rows in pending.items():
            fields=tuple(rows[0])
            frappe.db.bulk_insert(kind,fields=fields,values=[tuple(row.get(key) for key in fields) for row in rows])
        versions.flush()
        return dict(results=results,**(dict(error=dict(code=error.code)) if error else {}))
    for checkpoint in checkpoints:
        frappe.db.savepoint('checkpoint_acceptance')
        try:
            results.append(accept(checkpoint,cache,persist=write,versions=versions))
        except ControlError as error:
            frappe.db.rollback(save_point='checkpoint_acceptance')
            return finish(error)
    return finish()


def evidence(b):
    """Private fleet diagnostic export; no backend or participant exposure."""
    if frappe.db.get_value('Session',b['session'],'project')!=b['project']: raise ControlError('scope_mismatch')
    rows=frappe.get_all('Usage Ledger Entry',filters=dict(project=b['project'],session=b['session']),fields=['leg_type','quantity','disposition','usage_generation','sequence','cumulative','window_end'])
    latest={}
    for row in rows:
        key=row.usage_generation
        if key not in latest or int(row.sequence)>int(latest[key].sequence): latest[key]=row
    watermarks=[dict(generation=k,leg_type=r.leg_type,sequence=r.sequence,cumulative=r.cumulative,window_end=str(r.window_end)) for k,r in latest.items()]
    from jetbridge_control.metering.quarantine import visible
    return dict(caption_audio_samples=str(sum(int(r.quantity) for r in rows if r.leg_type=='caption')),quarantine_receipts=visible(b["project"],session=b["session"]),watermarks=watermarks,connected_milliseconds=str(sum(int(r.quantity) for r in rows if r.leg_type=='duration')),direct=str(sum(int(r.quantity) for r in rows if r.leg_type=='direct')),turn=str(sum(int(r.quantity) for r in rows if r.leg_type=='turn')),waived=sum(r.disposition=='waived' for r in rows))


def retirement(b):
    """Read-only fleet confirmation; quarantine retains local sequence custody.

    A terminal ledger row proves committed acceptance even when the gateway has
    already reclaimed its acknowledged payload. Never infer it from age alone.
    """
    sources=b.get('sources')
    if not isinstance(sources,list) or not 1<=len(sources)<=128:
        raise ControlError('invalid_request')
    retired=[]
    for row in sources:
        try:
            identity=json.loads(row['identity'])
            if not isinstance(identity,list) or len(identity)!=5 or any(not isinstance(v,str) or not 1<=len(v)<=140 for v in identity): raise ValueError()
            uint(row['sequence'])
        except (KeyError,TypeError,ValueError):
            raise ControlError('invalid_request')
        gid=digest(identity)
        latest=frappe.db.sql("SELECT sequence,disposition,reason FROM `tabUsage Ledger Entry` WHERE usage_generation=%s ORDER BY CAST(sequence AS UNSIGNED) DESC LIMIT 1",(gid,),as_dict=True)
        if not latest or latest[0].sequence!=row['sequence'] or latest[0].disposition!='waived' or latest[0].reason not in ('gateway_restart','unprovable_close_tail'): continue
        # Query immutable receipts by project, then compare the full identity.
        quarantines=frappe.get_all('Usage Quarantine Receipt',filters=dict(project=identity[0]),fields=['payload'])
        if any([q.get(k) for k in ('project','source_id','boot_id','execution_generation','leg_type')]==identity for q in (json.loads(r.payload) for r in quarantines)): continue
        retired.append(row)
    return dict(retired=retired)
