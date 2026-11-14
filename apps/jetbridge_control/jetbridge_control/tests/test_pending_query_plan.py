"""Guard the real pending query against retained usage-history scans."""
import os
import frappe
from jetbridge_control.authority import enforcement
from jetbridge_control.authority.operations import digest


def test_scoped_pending_uses_topic_range_without_rowid_filter(monkeypatch):
    frappe.init(site='control.localhost', sites_path=os.getcwd());frappe.connect()
    try:
        sql=frappe.db.sql
        plans=[]
        def observed(query,values=(),*args,**kwargs):
            if 'select name,payload from `tabOutbox`' in query:
                plans.extend(sql('EXPLAIN '+query,values,as_dict=True))
            return sql(query,values,*args,**kwargs)
        monkeypatch.setattr(frappe.db,'sql',observed)
        project='nt-plan-probe-000000000000-a'
        assert enforcement.pending(dict(sessions=[dict(project=project,room='absent',session=digest([project,'absent',1]))]))==[]
        assert plans
        assert all(p.key=='delivered_at_topic_index' and 'rowid filter' not in p.Extra.lower() for p in plans)
    finally:
        monkeypatch.undo();frappe.db.rollback();frappe.destroy()
