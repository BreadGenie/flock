import time
import uuid
import json
import os
import frappe
import pytest
from jetbridge_control.authority.operations import insert, ControlError, digest
from jetbridge_control.authority.grants import issue, consume
from jetbridge_control.authority.enforcement import moderate, pending, receipt, reconcile, lease, activate

@pytest.fixture(autouse=True)
def database():
    frappe.init(site='control.localhost',sites_path=os.getcwd()); frappe.connect()
    yield
    frappe.db.rollback(); frappe.destroy()

def setup():
    project='test-'+uuid.uuid4().hex
    insert('Project',project,status='active',resource_version=0)
    grant=issue(project,dict(room='room',subject='alice'))
    body=dict(token=grant['token'],project=project,room='room',protocol=1)
    claims=consume(body)
    lease(dict(project=project,session=claims['session'],generation='owner',node_id='node',worker_id='worker'))
    activate(dict(project=project,connection=claims['connection'],generation='owner'))
    return project,claims

def test_ban_join_renewal_replay_and_delivery():
    p,c=setup()
    fresh=issue(p,dict(room='room',subject='alice'))
    command=dict(kind='ban_subject',room='room',subject='alice',operation_id='ban')
    accepted=moderate(p,command)
    assert moderate(p,command)==accepted
    with pytest.raises(ControlError,match='operation_conflict'): moderate(p,{**command,'subject':'bob'})
    with pytest.raises(ControlError,match='subject_banned'): issue(p,dict(room='room',subject='alice'))
    for renewal in [None,c['connection']]:
        with pytest.raises(ControlError,match='subject_banned'):
            consume(dict(token=fresh['token'],project=p,room='room',protocol=1,renew_connection=renewal))
    rows=[r for r in pending({}) if r['payload']['project']==p]
    assert rows==[r for r in pending({}) if r['payload']['project']==p] # crash before ACK redelivers
    with pytest.raises(ControlError,match='project/room'): receipt(dict(id=rows[0]['id'],generation='other'))
    receipt(dict(id=rows[0]['id'],generation='owner')); receipt(dict(id=rows[0]['id'],generation='owner'))
    assert frappe.db.get_value('Outbox',rows[0]['id'],'enforcement_receipt')
    assert not [r for r in pending({}) if r['payload']['project']==p]

def test_end_and_remove():
    p,c=setup()
    moderate(p,dict(kind='remove_participant',room='room',subject='alice',operation_id='remove'))
    assert frappe.db.get_value('Connection Intent',c['connection'],'status')=='revoked'
    assert issue(p,dict(room='room',subject='alice')) # remove is not ban
    moderate(p,dict(kind='end_room',room='room',operation_id='end'))
    with pytest.raises(ControlError,match='room_ended'): issue(p,dict(room='room',subject='bob'))

def test_late_renewal_reconcile_and_owner_exclusion():
    p,c=setup()
    fresh=issue(p,dict(room='room',subject='alice'))
    frappe.db.set_value('Connection Intent',c['connection'],'expires_at','2000-01-01 00:00:00')
    with pytest.raises(ControlError,match='authority_expired'):
        consume(dict(token=fresh['token'],project=p,room='room',protocol=1,renew_connection=c['connection']))
    reconcile({})
    assert frappe.db.get_value('Connection Intent',c['connection'],'status')=='expired'
    with pytest.raises(ControlError,match='replacement_unavailable'):
        lease(dict(project=p,session=c['session'],generation='replacement',node_id='node',worker_id='worker'))
    frappe.db.set_value('Execution Assignment',digest([p,c['session'],'owner']),'lease_expires_at','2000-01-01 00:00:00')
    with pytest.raises(ControlError,match='lease_expired'):
        lease(dict(project=p,session=c['session'],generation='owner',node_id='node',worker_id='worker'))

def test_expired_owner_takeover_waits_for_clock_skew_margin(monkeypatch):
    from jetbridge_control.authority import enforcement
    from datetime import datetime
    p,c=setup()
    expiry=time.time()+10
    identity=digest([p,c['session'],'owner'])
    frappe.db.set_value('Execution Assignment',identity,'lease_expires_at',datetime.fromtimestamp(expiry))
    request=dict(project=p,session=c['session'],generation='replacement',node_id='node',worker_id='new-worker')
    monkeypatch.setattr(enforcement.time,'time',lambda: expiry+4.9)
    with pytest.raises(ControlError,match='replacement_unavailable'): lease(request)
    monkeypatch.setattr(enforcement.time,'time',lambda: expiry+5.1)
    assert lease(request)['generation']=='replacement'
    assert frappe.db.get_value('Execution Assignment',identity,'status')=='retired'
    with pytest.raises(ControlError,match='generation_retired'):
        lease({**request,'generation':'owner'})
