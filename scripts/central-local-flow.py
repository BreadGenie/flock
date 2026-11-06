"""Opt-in real-call fixture and sealed publication verification; local sites only."""
import hashlib
import json
import os
import secrets
import sys
from pathlib import Path
from uuid import uuid4

import frappe
from jetbridge_control.metering.central import Central, PREFIX
from jetbridge_control.metering.ledger import revision
from jetbridge_control.authority.operations import insert

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT / '.dev/control-bench/sites')
os.umask(0o077)
action, project = sys.argv[1:]
assert project.startswith('central-')
frappe.init(site='control.localhost')
frappe.connect()
try:
    if action == 'prepare':
        secret = secrets.token_hex(32)
        insert('Project', project, resource_version=0, status='active')
        hashed = hashlib.sha256(secret.encode()).hexdigest()
        insert('Backend Credential', hashed, project=project, secret_hash=hashed, status='active')
        path = ROOT / f'.dev/data/backend-{project}.json'
        path.write_text(json.dumps(dict(id=project, secret=secret)))
        path.chmod(0o600)
        frappe.db.commit()
    elif action == 'quantity':
        rows = frappe.get_all('Usage Ledger Entry', filters=dict(project=project), pluck='quantity')
        print(sum(int(q) for q in rows))
    elif action == 'publish':
        period = frappe.utils.nowdate()[:7]
        first = revision(dict(project=project, period=period, operation_id=str(uuid4())))
        seal = revision(dict(project=project, period=period, operation_id=str(uuid4())), seal=True)
        assert first['quantity'] == seal['quantity'] and seal['sealed']
        assert int(seal['quantity']) > 50000
        frappe.db.commit()
        frappe.destroy()
        config = json.loads((ROOT / '.dev/data/central-local.json').read_text())
        adapter = Central.http(config['url'], config['token'])
        results = {}
        for mode in ('Authoritative', 'Incremental'):
            service = 'Jetbridge ' + mode + ' Octets'
            payload = dict(service=service, quantity=seal['quantity'], cluster=None, sequence=7, period=period)
            # Dedicated Project's seal is a delta for Incremental. For Authoritative
            # use this local service's running period total across repeated flow runs.
            frappe.init(site='central.jetbridge.localhost'); frappe.connect()
            subject = config['subscriptions'][mode]['service_subject']
            def total():
                rows = frappe.get_all('Usage Rollup', filters=dict(resource_id=subject, period_start=period+'-01'), fields=['quantity','sequence'])
                return rows[0] if rows else frappe._dict(quantity=0, sequence=0)
            before = total()
            baseline = int(before.quantity)
            payload['sequence'] = int(before.sequence) + 1
            if mode == 'Authoritative': payload['quantity'] = str(baseline + int(seal['quantity']))
            frappe.destroy()
            def used():
                return int(adapter.request('GET', PREFIX+'check_service_allowance', adapter.headers, dict(service=service))['used'])
            expected_first = baseline + int(seal['quantity'])
            assert adapter.report(payload)['state'] == 'recorded'
            assert used() == expected_first
            assert adapter.report(payload)['state'] == 'recorded'
            assert used() == expected_first
            # Send a NEW report, consume the real committed response, then lose it
            # at the transport boundary. Retry the identical payload.
            lost = {**payload, 'sequence':payload['sequence']+1}
            if mode == 'Authoritative': lost['quantity'] = str(int(payload['quantity']) + int(seal['quantity']))
            def lose_response(*args):
                adapter.request(*args)
                raise TimeoutError('simulated loss after successful HTTP response')
            assert Central(lose_response, config['token']).report(lost)['state'] == 'unknown'
            assert used() == baseline + 2 * int(seal['quantity'])
            assert adapter.report(lost)['state'] == 'recorded'
            assert used() == baseline + 2 * int(seal['quantity'])
            frappe.init(site='central.jetbridge.localhost'); frappe.connect()
            after = total()
            expected = baseline + 2 * int(seal['quantity'])
            assert int(after.quantity) == expected, (after, expected)
            results[mode] = dict(baseline=baseline, first=expected_first, duplicate=expected_first, after=int(after.quantity), expected=expected,
                                 first_and_duplicate='recorded', lost='unknown', retry='recorded', sequence=after.sequence)
            frappe.destroy()
        evidence = dict(project=project, revision=first, seal=seal, results=results)
        path = ROOT / f'.dev/data/central-flow-{project}.json'
        path.write_text(json.dumps(evidence, indent=2)+'\n')
        print(json.dumps(evidence))
    else:
        raise ValueError(action)
finally:
    frappe.destroy()
