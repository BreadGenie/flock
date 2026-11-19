"""Replay exact checkpoint acceptance under the caller's Project lock."""

import json

import frappe

from jetbridge_control.authority.operations import ControlError, digest


def accepted(identity, quantity, disposition):
    return dict(accepted=True, entry=identity, quantity=quantity, disposition=disposition)


def quarantined(identity):
    return dict(accepted=True, receipt=identity, quantity='0', disposition='quarantined')


def load(identities):
    receipts = {}
    if identities:
        marks = ','.join(['%s'] * len(identities))
        for row in frappe.db.sql(f"""SELECT name, request_digest, accepted_quantity, accepted_disposition
            FROM `tabUsage Sequence` WHERE name IN ({marks}) FOR UPDATE""", identities, as_dict=True):
            receipts[row.name] = (row.request_digest, accepted(row.name, row.accepted_quantity,
                                  row.accepted_disposition) if row.accepted_quantity is not None else None)
        for row in frappe.db.sql(f"""SELECT name, request_digest FROM `tabUsage Quarantine Receipt`
            WHERE name IN ({marks}) FOR UPDATE""", identities, as_dict=True):
            receipts[row.name] = (row.request_digest, quarantined(row.name))
        for row in frappe.db.sql(f"""SELECT name, request_digest, accepted_quantity, accepted_disposition
            FROM `tabUsage Evidence Archive` WHERE name IN ({marks}) FOR UPDATE""", identities, as_dict=True):
            receipts[row.name] = (row.request_digest, accepted(row.name, row.accepted_quantity, row.accepted_disposition))
    return receipts


def replay(checkpoint, identity, receipt):
    if receipt is None:
        return None
    request_digest, result = receipt
    if request_digest != digest(checkpoint):
        raise ControlError('operation_conflict')
    if result is not None:
        return result

    # A legacy worker can commit after the migration's cursor has passed.
    # Read its original committed result until maintenance verifies the copy.
    operation_id = 'usage-' + identity
    rows = frappe.db.sql("""SELECT request_digest, result FROM `tabOperation`
        WHERE name=%s AND status='accepted' FOR UPDATE""",
        digest([checkpoint['project'], operation_id]), as_dict=True)
    if not rows:
        raise RuntimeError('missing_checkpoint_receipt')
    if rows[0].request_digest != digest([dict(kind='usage_checkpoint', payload=checkpoint), None]):
        raise ControlError('operation_conflict')
    return json.loads(rows[0].result)
