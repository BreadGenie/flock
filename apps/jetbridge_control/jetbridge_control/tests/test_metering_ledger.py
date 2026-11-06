from datetime import datetime
import os
import uuid
import frappe
import pytest
from jetbridge_control.tests.test_authority_enforcement import setup
from jetbridge_control.metering import ledger
from jetbridge_control.authority.operations import ControlError

@pytest.fixture(autouse=True)
def database():
    frappe.init(site='control.localhost', sites_path=os.getcwd()); frappe.connect()
    yield
    frappe.db.rollback(); frappe.destroy()

def sample():
    p,c=setup()
    return dict(project=p, connection=c['connection'], execution_generation='owner', source_id='transport', boot_id='boot', leg_type='direct', sequence='1', cumulative='100', window_start=str(datetime.now().replace(microsecond=0)), window_end=str(datetime.now().replace(microsecond=0)))

def test_duplicate_reorder_reset_and_trusted_attribution():
    b=sample()
    assert ledger.accept(b)['quantity']=='100'
    assert ledger.accept(b)['quantity']=='100'
    assert ledger.accept({**b,'sequence':'3','cumulative':'250'})['quantity']=='150'
    assert ledger.accept({**b,'sequence':'2','cumulative':'200'})['quantity']=='0'
    with pytest.raises(ControlError): ledger.accept({**b,'sequence':'4','cumulative':'1'})
    assert ledger.accept({**b,'boot_id':'restart','cumulative':'7'})['quantity']=='7'
    with pytest.raises(ControlError): ledger.accept({**b,'sequence':'5','execution_generation':'forged'})
    with pytest.raises(ControlError): ledger.accept({**b,'cumulative':'101'})
    assert ledger.revision(dict(project=b['project'],period='2026-11',operation_id='view'))['quantity']=='257'

def test_crash_rollback_waiver_seal_and_immutable_revision():
    b=sample()
    frappe.db.savepoint('crash')
    ledger.accept(b)
    frappe.db.rollback(save_point='crash')
    assert ledger.accept(b)['quantity']=='100'
    assert ledger.accept({**b,'sequence':'2','cumulative':'999','waived':True,'reason':'worker_lost'})['quantity']=='0'
    view=dict(project=b['project'],period='2026-11',operation_id='revision')
    before=ledger.revision(view)
    assert before['quantity']=='100'
    assert before['synthetic_amount']=='3.00E-7'
    sealed=ledger.revision({**view,'operation_id':'seal'},seal=True)
    assert sealed['sealed']
    assert ledger.accept({**b,'sequence':'3','cumulative':'1200'})['disposition']=='waived'
    assert ledger.revision({**view,'operation_id':'later'})==sealed
    doc=frappe.get_doc('Usage Revision',frappe.get_all('Usage Revision',filters={'project':b['project']},pluck='name')[0])
    doc.payload='{}'
    with pytest.raises(frappe.ValidationError): doc.save(ignore_permissions=True)
