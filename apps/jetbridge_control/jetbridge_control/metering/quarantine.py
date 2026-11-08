"""Operator-only custody receipts. They are never ledger quantities or baselines."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import frappe
from frappe.utils import get_datetime
from jetbridge_control.authority.operations import ControlError, digest, execute, insert


def authenticate(authorization):
    try:
        credentials=json.loads(Path(os.environ['JETBRIDGE_DATA_DIR'],'metering-operators.json').read_text())
    except FileNotFoundError:
        raise ControlError('invalid_operator_credentials')
    scheme, _, token=authorization.partition(' ')
    if scheme!='Bearer' or not token.startswith('jbop_'): raise ControlError('invalid_operator_credentials')
    hashed=hashlib.sha256(token.encode()).hexdigest()
    # Explicitly reject the fleet credential even if misprovisioned in this file.
    fleet=Path(os.environ['JETBRIDGE_DATA_DIR'],'fleet-secret').read_text().strip()
    if hmac.compare_digest(token,fleet): raise ControlError('invalid_operator_credentials')
    for identity, saved in credentials.items():
        if identity and hmac.compare_digest(hashed,saved): return identity
    raise ControlError('invalid_operator_credentials')


def quarantine(request,operator):
    from jetbridge_control.metering import ledger
    raw=request.get('checkpoint'); reason=request.get('reason')
    if not operator or not isinstance(raw,str) or not isinstance(reason,str) or not reason.strip() or len(reason)>1000:
        raise ControlError('invalid_request')
    b=json.loads(raw)
    gid=digest([b['project'],b['source_id'],b['boot_id'],b['execution_generation'],b['leg_type']])
    ledger.uint(b['sequence'])
    identity=digest([gid,b['sequence']])
    op='usage-'+identity
    payload_digest=hashlib.sha256(raw.encode()).hexdigest()
    def apply():
        # Validate the rejection against real control, then discard all attempted
        # policy writes. This callback runs under the same Project lock.
        frappe.db.savepoint('quarantine_validation')
        try:
            ledger.accept(b)
        except ControlError as error:
            rejected=error.code
        else:
            raise ControlError('checkpoint_is_valid')
        finally:
            frappe.db.rollback(save_point='quarantine_validation')
        # Do not waive spoofed attribution or malformed identity. The operator
        # can reconcile event windows, never assign somebody else's usage.
        if rejected not in ('ambiguous_window','reversed_window','outside_authority','unbounded_liveness'):
            raise ControlError('checkpoint_not_quarantinable')
        connection=frappe.get_doc('Connection Intent',b['connection'])
        if connection.project!=b['project'] or connection.generation!=b['execution_generation']:
            raise ControlError('scope_mismatch')
        periods=sorted({get_datetime(b[k]).strftime('%Y-%m') for k in ('window_start','window_end')})
        insert('Usage Quarantine Receipt',identity,project=b['project'],session=connection.session,connection=connection.name,
               checkpoint_identity=identity,payload=raw,payload_digest=payload_digest,request_digest=digest(b),
               rejection_reason=rejected,operator_identity=operator,operator_reason=reason,periods=json.dumps(periods))
        return dict(accepted=True,receipt=identity,quantity='0',disposition='quarantined')
    # Same identity and digest discipline as ordinary checkpoint acceptance.
    result=execute(b['project'],op,dict(kind='usage_checkpoint',payload=b),None,apply)
    receipt=frappe.db.get_value('Usage Quarantine Receipt',identity,['payload_digest','operator_identity','operator_reason'],as_dict=True)
    if not receipt: raise ControlError('checkpoint_already_accepted')
    if receipt.payload_digest!=payload_digest or receipt.operator_identity!=operator or receipt.operator_reason!=reason:
        raise ControlError('quarantine_conflict')
    return result


def visible(project,period=None,session=None):
    filters=dict(project=project)
    if session: filters['session']=session
    rows=frappe.get_all('Usage Quarantine Receipt',filters=filters,fields=['name','payload','payload_digest','rejection_reason','operator_identity','operator_reason','periods'])
    result=[]
    for r in sorted(rows,key=lambda r:r.name):
        if period is not None and period not in json.loads(r.periods): continue
        checkpoint=json.loads(r.payload)
        identity={key:checkpoint[key] for key in ('source_id','boot_id','execution_generation','leg_type','sequence','window_start','window_end')}
        result.append(dict(receipt=r.name,payload_digest=r.payload_digest,rejection_reason=r.rejection_reason,
                           operator_identity=r.operator_identity,operator_reason=r.operator_reason,
                           quantity='0',disposition='quarantined',waived=True,**identity))
    return result
