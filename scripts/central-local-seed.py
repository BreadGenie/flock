"""Synthetic fixtures, exclusively in Jetbridge's local Central site."""
import inspect
import json
import os
from pathlib import Path

import frappe

ROOT = Path(__file__).resolve().parents[1]
SITE = 'central.jetbridge.localhost'
os.umask(0o077)
os.chdir(ROOT / '.dev/control-bench/sites')
frappe.init(site=SITE)
frappe.connect()
try:
    assert frappe.conf.db_port == 3320
    frappe.set_user('Administrator')
    from central.billing.tests.utils import ensure_team, complete_billing_profile, give_team_a_card
    from central.billing.tests.test_service_metering import _make_metered_family
    from central.infrastructure.doctype.pilot_credential.pilot_credential import PilotCredential
    from central.billing.api import billing_api

    team = ensure_team('jetbridge-test', owner='Administrator')
    complete_billing_profile(team)
    give_team_a_card(team)  # inert synthetic IDs; no gateway enabled or contacted
    for mode in ('Authoritative', 'Incremental'):
        plan = 'jetbridge-' + mode.lower()
        if not frappe.db.exists('Plan', plan):
            _make_metered_family('Jetbridge ' + mode, 'Jetbridge ' + mode + ' Octets', plan,
                                 reporting_mode=mode, rate=0.000000003)
    for unit in ('GB','Minutes'):
        for mode in ('Authoritative','Incremental'):
            plan='jetbridge-'+mode.lower()+'-'+unit.lower()
            if not frappe.db.exists('Plan',plan):
                _make_metered_family('Jetbridge '+mode+' '+unit,'Jetbridge '+mode+' '+unit,plan,reporting_mode=mode,rate=1)
    token = PilotCredential.mint(team, 'jetbridge-local-service')
    frappe.local.pilot_credential = frappe._dict(team=team)
    subscriptions = {}
    for mode in ('Authoritative', 'Incremental'):
        subscriptions[mode] = inspect.unwrap(billing_api.subscribe_service)(plan='jetbridge-' + mode.lower())
    for unit in ('GB','Minutes'):
        for mode in ('Authoritative','Incremental'):
            subscriptions[mode+' '+unit]=inspect.unwrap(billing_api.subscribe_service)(plan='jetbridge-'+mode.lower()+'-'+unit.lower())
    frappe.db.commit()
    path = ROOT / '.dev/data/central-local.json'
    path.write_text(json.dumps(dict(url='http://central.jetbridge.localhost:8021', host=SITE, token=token,
                                   team=team, subscriptions=subscriptions), indent=2) + '\n')
    path.chmod(0o600)
    print('Seeded jetbridge-test, two synthetic meters and subscriptions; credentials saved mode 0600.')
finally:
    frappe.destroy()
