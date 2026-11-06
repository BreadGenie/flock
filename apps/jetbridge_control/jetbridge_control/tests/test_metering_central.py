import pytest
from jetbridge_control.metering.central import Central, FakeCentral

@pytest.mark.parametrize('mode',['Authoritative','Incremental'])
def test_service_only_duplicate_unknown_report_and_payment(mode):
    fake=FakeCentral(mode=mode)
    adapter=Central(fake.request,'test-pilot')
    adapter.enroll('synthetic-plan','local')
    payload=dict(service='octets',quantity='100',cluster='local',sequence=1,period='2026-11')
    fake.lose_response=True
    assert adapter.report(payload)['state']=='unknown'
    assert adapter.report(payload)['state']=='recorded'
    assert adapter.report(payload)['state']=='recorded'
    assert fake.quantity==100
    assert adapter.payment('checkout')['state']=='pending'
    fake.payment_status='paid'
    assert adapter.payment('checkout')['state']=='succeeded'
    fake.payment_status='Failed'
    assert adapter.payment('checkout')['state']=='failed'
    fake.unavailable=True
    assert adapter.payment('checkout')['state']=='unknown'

def test_readiness_is_a_proposal_not_an_existing_central_route():
    fake=FakeCentral()
    adapter=Central(fake.request,'test-pilot')
    assert adapter.readiness({'sealed':True})=={'state':'unsupported','invoice_ready':False}
    assert fake.calls==[]

def test_authoritative_refuses_decrease_incremental_drops_reorder():
    for mode in ['Authoritative','Incremental']:
        fake=FakeCentral(mode=mode); adapter=Central(fake.request,'test-pilot')
        adapter.enroll('plan',None)
        payload=dict(service='octets',quantity='100',cluster=None,sequence=2,period='2026-11')
        adapter.report(payload)
        result=adapter.report({**payload,'quantity':'20','sequence':1})
        assert fake.quantity==100
        assert result['state']==('unknown' if mode=='Authoritative' else 'recorded')

def test_proposed_invoice_gate_service_only_duplicate_seals_and_unknown_payment():
    from jetbridge_control.metering.central.proposal import InvoiceGate
    gate=InvoiceGate({'octets','connection_ms'})
    with pytest.raises(ValueError,match='awaiting_usage'): gate.draft('2026-11')
    receipt=dict(service='octets',revision='r1',quantity='100',sealed=True)
    gate.seal('2026-11',receipt);gate.seal('2026-11',receipt)
    with pytest.raises(ValueError,match='seal_conflict'): gate.seal('2026-11',{**receipt,'quantity':'101'})
    with pytest.raises(ValueError,match='awaiting_usage'): gate.draft('2026-11')
    gate.seal('2026-11',dict(service='connection_ms',revision='zero',quantity='0',sealed=True))
    invoice=gate.draft('2026-11')
    assert invoice['synthetic_amount']=='0.000000300'
    assert gate.draft('2026-11')==invoice
    assert gate.reconcile_payment('unknown')=='held'
    assert gate.reconcile_payment('pending')=='held'
    assert gate.reconcile_payment('succeeded')=='settled'
