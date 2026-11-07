"""Durable moderation, closed owner assignment and at-least-once delivery.
Local native deadlines permit takeover after lease expiry plus skew margin.
"""
import json
import time
from datetime import datetime, timezone
import frappe
from frappe.utils import get_datetime, now_datetime
from .operations import ControlError, execute, digest, insert, lock
from .grants import name, allowed

def moderate(project, b):
    kind = b.get('kind')
    if kind not in ('remove_participant','ban_subject','end_room') or not b.get('operation_id'):
        raise ControlError('invalid_request')
    room = name(b.get('room'))
    subject = name(b.get('subject')) if kind != 'end_room' else None
    def apply():
        rid = digest([project,room])
        if not frappe.db.exists('Room',rid): raise ControlError('not_found')
        if kind == 'end_room':
            frappe.db.set_value('Room',rid,'status','ended')
        if kind == 'ban_subject':
            bans = json.loads(frappe.db.get_value('Room',rid,'banned_subjects') or '[]')
            frappe.db.set_value('Room',rid,'banned_subjects',json.dumps(sorted(set(bans+[subject]))))
        session = digest([project,room,1])
        filters = dict(project=project,session=session,status=['in',['intended','active']])
        if subject: filters['subject']=subject
        connections = frappe.get_all('Connection Intent',filters=filters,pluck='name')
        for cid in connections: frappe.db.set_value('Connection Intent',cid,'status','revoked')
        assignments = {}
        unassigned = []
        for cid in connections:
            generation = frappe.db.get_value('Connection Intent',cid,'generation')
            if generation: assignments.setdefault(generation,[]).append(cid)
            else: unassigned.append(cid)
        return dict(accepted=True,project=project,room=room,subject=subject,reason=kind,connections=connections,assignments=assignments,unassigned=unassigned)
    return execute(project,b['operation_id'],dict(kind=kind,payload=b),b.get('expected_resource_version'),apply)

def lease(b):
    project, session, generation = b['project'], b['session'], name(b['generation'])
    protocol=b.get('execution_protocol',1)
    if protocol not in (1,2) or (protocol==1 and b.get('shard_id')): raise ControlError('unsupported_execution_protocol')
    shard=name(b.get('shard_id')) if protocol==2 else ''
    cohort=name(b.get('cohort_id')) if protocol==2 else ''
    lock(project)
    if frappe.db.get_value('Session',session,'project') != project: raise ControlError('scope_mismatch')
    row = frappe.get_doc('Session', session)
    room = frappe.db.get_value('Room',row.room,'room_id')
    allowed(project,room,'')
    assignments = frappe.get_all('Execution Assignment',filters=dict(project=project,session=session),fields=['*'])
    identity=digest([project,session,generation])
    now=time.time()
    if any(a.generation == generation and a.status == 'retired' for a in assignments): raise ControlError('generation_retired')
    if any(a.generation == generation and ((a.shard_id or '') != shard or (a.cohort_id or '') != cohort) for a in assignments): raise ControlError('scope_mismatch')
    assignments = [a for a in assignments if a.status != 'retired']
    if protocol==2:
        foreign=[a for a in assignments if (a.cohort_id or '') != cohort]
        if any(get_datetime(a.lease_expires_at).replace(tzinfo=timezone.utc).timestamp()+5 > now for a in foreign): raise ControlError('replacement_unavailable')
        for a in foreign: frappe.db.set_value('Execution Assignment',a.name,'status','retired')
        assignments=[a for a in assignments if (a.cohort_id or '')==cohort and (a.shard_id or '')==shard]
    if any(a.name != identity for a in assignments):
        # The project lock serializes retirement and replacement in this transaction.
        if any(a.name == identity or get_datetime(a.lease_expires_at).replace(tzinfo=timezone.utc).timestamp()+5 > now for a in assignments):
            raise ControlError('replacement_unavailable')
        for a in assignments:
            frappe.db.set_value('Execution Assignment',a.name,'status','retired')
        assignments = []
    if assignments:
        old=assignments[0]
        if old.node_id != b['node_id'] or old.worker_id != b['worker_id']: raise ControlError('scope_mismatch')
        if get_datetime(old.lease_expires_at) <= datetime.now(timezone.utc).replace(tzinfo=None): raise ControlError('lease_expired')
        frappe.db.set_value('Execution Assignment',identity,'lease_expires_at',datetime.fromtimestamp(now+60, timezone.utc).replace(tzinfo=None))
    else:
        insert('Execution Assignment',identity,project=project,session=session,node_id=b['node_id'],worker_id=b['worker_id'],generation=generation,shard_id=shard,cohort_id=cohort,execution_protocol=protocol,status='active',lease_expires_at=datetime.fromtimestamp(now+60, timezone.utc).replace(tzinfo=None))
    return dict(expires_at=now+60,generation=generation,shard_id=shard,cohort_id=cohort,execution_protocol=protocol)

def activate(b):
    lock(b['project'])
    row=frappe.get_doc('Connection Intent',b['connection'])
    assignment=frappe.db.get_value('Execution Assignment',digest([b['project'],row.session,b['generation']]),['lease_expires_at'],as_dict=True)
    if row.project!=b['project'] or row.status!='intended' or get_datetime(row.expires_at)<=datetime.now(timezone.utc).replace(tzinfo=None) or not assignment or get_datetime(assignment.lease_expires_at)<=datetime.now(timezone.utc).replace(tzinfo=None): raise ControlError('authority_expired')
    grant=json.loads(frappe.db.get_value('Grant',row.grant,'claims'))
    allowed(row.project,grant['room'],row.subject)
    frappe.db.set_value('Connection Intent',row.name,dict(status='active',generation=b['generation']))
    return dict(active=True)

def pending(b):
    # Reads do not mark delivered: a lost response/crash redelivers the same row.
    rows=frappe.get_all('Outbox',filters={'delivered_at':['is','not set'],'topic':['in',['remove_participant','ban_subject','end_room']]},fields=['name','payload'],order_by='creation asc',limit_page_length=100)
    return [dict(id=r.name,payload=json.loads(r.payload)) for r in rows]

def receipt(b):
    project=b.get('project')
    if project:
        # New callers carry scope so no stale Outbox read precedes serialization.
        lock(project)
        row=frappe.get_doc('Outbox',b['id'],for_update=True)
        if row.project != project: raise ControlError('scope_mismatch')
    else:
        # Legacy single-owner callers remain supported; ambiguous conflicts retry.
        row=frappe.get_doc('Outbox',b['id']); lock(row.project)
        row=frappe.get_doc('Outbox',b['id'],for_update=True)
    payload=json.loads(row.payload)
    # Freeze the assignment roster at command acceptance. A later owner cannot
    # acknowledge a different execution's native close barrier.
    assignments=payload.get('assignments')
    if assignments is None:  # Backward-compatible delivery of existing outbox rows.
        assignments={}
        for cid in payload['connections']:
            generation=frappe.db.get_value('Connection Intent',cid,'generation')
            if generation: assignments.setdefault(generation,[]).append(cid)
    generation=b['generation']
    if assignments and generation not in assignments: raise ControlError('scope_mismatch')
    receipts=json.loads(row.get('assignment_receipts') or '{}')
    if not receipts and row.delivered_at:
        saved=json.loads(row.enforcement_receipt or '{}')
        receipts=saved.get('assignments') or {saved.get('generation'):dict(observed_at=saved.get('observed_at'))}
    receipts.setdefault(generation,dict(observed_at=time.time()))
    delivered=all(g in receipts for g in assignments) and not payload.get('unassigned')
    result=dict(generation=generation,reason=payload['reason'],observed_at=time.time(),assignments=receipts)
    if not row.delivered_at:
        values=dict(assignment_receipts=json.dumps(receipts))
        if delivered:
            values.update(delivered_at=datetime.now(timezone.utc).replace(tzinfo=None),enforcement_receipt=json.dumps(result))
        frappe.db.set_value('Outbox',row.name,values)
    return dict(delivered=bool(row.delivered_at) or delivered,assignments=sorted(receipts),enforcement_receipt=json.loads(row.enforcement_receipt) if row.enforcement_receipt else (result if delivered else None))

def reconcile(b):
    # An expired intent cannot allocate or renew. Keep undelivered moderation rows
    # pending when a crashed worker's actual enforcement was not observed.
    frappe.db.sql("update `tabConnection Intent` set status='expired' where status in ('intended','active') and expires_at <= %s", datetime.now(timezone.utc).replace(tzinfo=None))
    return dict(reconciled=True)

def retire(b):
    # Trusted fleet only; gateway sends this after native router-close barrier.
    lock(b['project'])
    identity = digest([b['project'],b['session'],b['generation']])
    if frappe.db.exists('Execution Assignment',identity):
        frappe.db.set_value('Execution Assignment',identity,'status','retired')
    return dict(retired=True)
