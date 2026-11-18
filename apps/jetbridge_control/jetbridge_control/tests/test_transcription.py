import hashlib
from uuid import uuid4

import frappe
import pytest

from jetbridge_control.authority.operations import ControlError
from jetbridge_control.processing import runs, transcription as tx
from jetbridge_control.tests.test_processing_runs import session


def test_capture_restart_preserves_audio_and_fences_publication(session, monkeypatch):
    now = 100_000
    monkeypatch.setattr(runs, 'milliseconds', lambda: now)
    capture = {**session, 'title': 'Weekly meeting', 'names': ['Ada']}
    opened = tx.dispatch('start', capture)
    assert opened['state'] == 'capturing'
    with pytest.raises(ControlError, match='capture_busy'):
        tx.dispatch('start', {**capture, 'run': uuid4().hex})
    pcm = b'\x00\x01' * 2400
    segment = uuid4().hex
    tx.dispatch('append', {**capture, 'source': segment, 'start_ms': 0,
                           'speaker_id': 'ada', 'speaker_name': 'Ada', 'pcm': pcm.hex()})
    now += 9000
    claim = tx.dispatch('claim', {'pool': tx.POOL})
    assert claim['work']['gaps'][0]['reason'] == 'service_restart'
    source = claim['work']['sources'][0]
    assert source['sha256'] == hashlib.sha256(pcm).hexdigest()
    with pytest.raises(ControlError, match='processing_fenced'):
        tx.dispatch('source', {**claim, 'run': uuid4().hex, 'source': segment})
    assert tx.dispatch('source', {**claim, 'source': segment})['pcm'] == pcm.hex()
    tx.dispatch('checkpoint', {**claim, 'source': segment, 'text': 'Hello.'})
    first = tx.dispatch('finish', claim)
    assert first['state'] == 'partial'
    assert tx.dispatch('finish', claim) == first
    result = tx.application('artifact', session['project'], {'capture': capture['run']})
    assert 'Ada: Hello.' in result['text']
    assert 'Possible missing audio' in result['text']
    assert frappe.db.sql('select size from jb_capture_source where capture=%s', capture['run'])
    tx.application('ack', session['project'], {'capture': capture['run']})
    assert not frappe.db.sql('select size from jb_capture_source where capture=%s', capture['run'])
    assert tx.application('artifact', session['project'], {'capture': capture['run']}) == result


def test_fair_claim_checkpoint_retry_and_retention(session, monkeypatch):
    from jetbridge_control.authority import sessions
    from jetbridge_control.authority.operations import insert

    now = 200_000
    monkeypatch.setattr(runs, 'milliseconds', lambda: now)

    def enqueue(scope):
        capture = {**scope, 'run': uuid4().hex}
        tx.dispatch('start', capture)
        source = uuid4().hex
        tx.dispatch('append', {**capture, 'source': source, 'start_ms': 0,
                               'speaker_id': 'ada', 'speaker_name': 'Ada', 'pcm': 'ff00' * 2400})
        tx.dispatch('stop', capture)
        return capture['run'], source

    first, _ = enqueue(session)
    now += 1
    second, _ = enqueue(session)
    other_project = uuid4().hex
    insert('Project', other_project, status='active', resource_version=0)
    other_session = sessions.ensure(other_project, dict(room='room', operation_id='ensure'))
    other, source = enqueue({**session, 'project': other_project, 'session': other_session['session']})

    job = tx.dispatch('claim', {'pool': tx.POOL})
    assert tx.dispatch('finish', {**job, 'retry': True}) == {'capture': first, 'state': 'retry_wait'}
    alternate = tx.dispatch('claim', {'pool': tx.POOL})
    assert alternate['work']['sources'][0]['source_id'] == source
    with pytest.raises(ControlError, match='not_found'):
        tx.application('artifact', session['project'], {'capture': other})
    tx.dispatch('checkpoint', {**alternate, 'source': source, 'text': 'Hola.', 'transcribed': True})
    now += tx.LEASE_MS
    third = tx.dispatch('claim', {'pool': tx.POOL})
    assert tx.dispatch('finish', {**third, 'retry': True})['capture'] == second
    retry = tx.dispatch('claim', {'pool': tx.POOL})
    assert retry['run'] == job['run']
    assert retry['attempt'] != job['attempt']
    assert tx.dispatch('finish', {**retry, 'retry': True})['capture'] == first

    now += 60_000
    for _ in range(9):
        retry = tx.dispatch('claim', {'pool': tx.POOL})
        if retry:
            tx.dispatch('finish', {**retry, 'retry': True})
        now += 60_000
    assert tx.application('artifact', other_project, {'capture': other})['text'].endswith('Ada: Hola.\n')
    with pytest.raises(ControlError, match='not_found'):
        tx.application('artifact', session['project'], {'capture': first})
    tx.application('ack', session['project'], {'capture': first})
    from frappe import db
    assert db.sql('select size from jb_capture_source where capture=%s', first)
    now += tx.KEEP_MS + 60_000
    tx.dispatch('maintain', {})
    assert not db.sql('select size from jb_capture_source where capture=%s', first)
    assert db.sql('select size from jb_capture_source where capture=%s', other)


def test_capture_cap_encryption_and_admission_limits(session, monkeypatch):
    from jetbridge_control.authority import sessions

    now = 400_000
    monkeypatch.setattr(runs, 'milliseconds', lambda: now)
    encrypted = sessions.ensure(session['project'], dict(room='encrypted', operation_id='encrypted',
                                                          e2ee_required=True))
    with pytest.raises(ControlError, match='capture_encrypted'):
        tx.dispatch('start', {**session, 'room': 'encrypted', 'session': encrypted['session']})
    monkeypatch.setenv('JETBRIDGE_TRANSCRIPTION_STORAGE_BYTES', '1')
    with pytest.raises(ControlError, match='capture_storage_limit'):
        tx.dispatch('start', session)
    monkeypatch.delenv('JETBRIDGE_TRANSCRIPTION_STORAGE_BYTES')
    monkeypatch.setenv('JETBRIDGE_TRANSCRIPTION_PROJECT_ACTIVE', '1')
    monkeypatch.setattr(runs, 'OWNER_MS', tx.CAP_MS + 2000)
    tx.dispatch('start', session)
    second = sessions.ensure(session['project'], dict(room='second', operation_id='second-room'))
    with pytest.raises(ControlError, match='capture_capacity'):
        tx.dispatch('start', {**session, 'run': uuid4().hex, 'room': 'second', 'session': second['session']})
    # Hold the gateway lease across the cap so the stop is attributable to
    # duration rather than gateway interruption.
    now += tx.CAP_MS - 1
    assert tx.dispatch('touch', session)['state'] == 'capturing'
    now += 1
    assert tx.dispatch('touch', session)['reason'] == 'capture_cap'
    assert tx.dispatch('claim', {'pool': tx.POOL})['work']['sources'] == []
