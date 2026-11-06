from datetime import datetime
import hashlib
import json
import re
import secrets
import time
import uuid
import frappe
from frappe.utils import now_datetime, get_datetime
from jetbridge_control.authority.operations import ControlError, digest, insert, execute, lock


def name(value):
    if not isinstance(value, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,80}', value):
        raise ControlError('invalid_request')
    return value

def backend(header):
    secret = (header or '').removeprefix('Bearer ')
    row = frappe.db.get_value('Backend Credential', hashlib.sha256(secret.encode()).hexdigest(), ['project','status'], as_dict=True)
    if not row or row.status not in ('active', 'rotating'):
        raise ControlError('invalid_credentials')
    if frappe.db.get_value('Project', row.project, 'status') != 'active':
        raise ControlError('invalid_credentials')
    return row.project

def issue(project, b):
    room, subject = name(b.get('room')), name(b.get('subject'))
    endpoint = name(b.get('endpoint', subject))
    if b.get('project', project) != project:
        raise ControlError('scope_mismatch')
    ttl = b.get('ttl', 300)
    if type(ttl) is not int or not 1 <= ttl <= 300:
        raise ControlError('invalid_request')
    def apply():
        rid = digest([project, room])
        if not frappe.db.exists('Room', rid):
            insert('Room', rid, project=project, room_id=room, resource_version=0, status='open')
        sid = digest([project, room, 1])
        if not frappe.db.exists('Session', sid):
            insert('Session', sid, project=project, room=rid, session_id=rid, incarnation=1, status='active', resource_version=0)
        token = secrets.token_urlsafe(48)
        jti, connection = str(uuid.uuid4()), str(uuid.uuid4())
        claims = dict(v=1, iss='jetbridge-local', aud='jetbridge-participant', project=project, room=room,
                      subject=subject, endpoint=endpoint, actions=['join','publish','subscribe'], session=sid,
                      incarnation=1, connection=connection, jti=jti, exp=int(time.time())+ttl)
        insert('Grant', jti, project=project, subject=subject, endpoint=endpoint, actions=json.dumps(claims['actions']),
               session=sid, connection=connection, expires_at=datetime.fromtimestamp(claims['exp']),
               token_hash=hashlib.sha256(token.encode()).hexdigest(), claims=json.dumps(claims))
        return dict(token=token, project=project, room=room, protocol=1)
    return execute(project, b.get('operation_id', str(uuid.uuid4())), dict(kind='issue_grant', payload=b), b.get('expected_resource_version'), apply)

def consume(b):
    token = b.get('token')
    if not isinstance(token, str) or len(token)>4096:
        raise ControlError('invalid_grant')
    gid = frappe.db.get_value('Grant', {'token_hash':hashlib.sha256(token.encode()).hexdigest()}, 'name')
    if not gid:
        raise ControlError('invalid_grant')
    grant = frappe.get_doc('Grant', gid)
    lock(grant.project)
    rows = frappe.db.sql('select * from `tabGrant` where name=%s for update', gid, as_dict=True)
    grant = frappe._dict(rows[0])
    claims = json.loads(grant.claims)
    if claims['project'] != b.get('project') or claims['room'] != b.get('room'):
        raise ControlError('scope_mismatch')
    if b.get('protocol') != 1:
        raise ControlError('unsupported_protocol')
    def apply():
        if claims['exp'] <= time.time():
            raise ControlError('grant_expired')
        if grant.consumed_at:
            raise ControlError('grant_replayed')
        frappe.db.set_value('Grant', gid, 'consumed_at', now_datetime())
        insert('Connection Intent', claims['connection'], project=grant.project, session=grant.session,
               subject=grant.subject, endpoint=grant.endpoint, connection_id=claims['connection'],
               grant=gid, status='intended', expires_at=grant.expires_at)
        return claims
    return execute(grant.project, b.get('operation_id', str(uuid.uuid4())), dict(kind='consume_grant', payload=b), None, apply)

def release(b):
    project = name(b.get('project'))
    lock(project)
    cid = b.get('connection')
    row = frappe.db.get_value('Connection Intent', cid, 'project')
    if row != project:
        raise ControlError('scope_mismatch')
    def apply():
        frappe.db.set_value('Connection Intent', cid, 'status', 'released')
        return dict(released=True)
    return execute(project, b.get('operation_id', str(uuid.uuid4())), dict(kind='release_connection',payload=b), None, apply)
