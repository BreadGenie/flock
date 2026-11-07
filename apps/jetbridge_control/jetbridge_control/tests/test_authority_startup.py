"""Cold framework bootstrap must not leak its transaction into a private request."""
import io
import json
import os
from pathlib import Path
import frappe
from jetbridge_control.api import application


def test_health_after_framework_bootstrap_reads_starts_a_fresh_request_transaction(monkeypatch):
    connect=frappe.connect
    def bootstrap_read(*args,**kwargs):
        connect(*args,**kwargs)
        # Real MariaDB read models cold framework metadata/timezone initialization.
        frappe.db.sql('select resource_version from `tabProject` limit 1')
    monkeypatch.setattr(frappe,'connect',bootstrap_read)
    secret=Path(os.environ['JETBRIDGE_DATA_DIR'],'fleet-secret').read_text().strip()
    status=[]
    result=application(dict(HTTP_AUTHORIZATION='Bearer '+secret,HTTP_X_JETBRIDGE_PROTOCOL='1',REQUEST_METHOD='POST',PATH_INFO='/internal/v1/health',CONTENT_LENGTH='2',**{'wsgi.input':io.BytesIO(b'{}')}),lambda value,headers:status.append(value))
    assert status==['200 OK']
    assert json.loads(b''.join(result))['execution_protocols']==[1,2]
