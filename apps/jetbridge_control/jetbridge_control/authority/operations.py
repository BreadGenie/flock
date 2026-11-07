"""Transaction boundary. Callers commit only after this returns; exceptions roll back.
Project row lock serializes commands, including first-use operation identities.
"""
import hashlib
import json
from time import perf_counter
import frappe

class ControlError(Exception):
    def __init__(self, code):
        self.code = code
        super().__init__("Grant does not authorize this project/room" if code == "scope_mismatch" else code)

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)

def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()

def insert(kind, name, **fields):
    return frappe.get_doc(dict(doctype=kind, name=name, **fields)).insert(ignore_permissions=True)

def lock(project):
    started = perf_counter()
    try:
        rows = frappe.db.sql('select resource_version from `tabProject` where name=%s for update', project)
    finally:
        frappe.local.project_lock_ms = getattr(frappe.local, 'project_lock_ms', 0.0) + (perf_counter() - started) * 1000
    if not rows:
        raise ControlError('scope_mismatch')
    return rows[0][0] or 0

def execute(project, operation_id, request, expected_resource_version, apply):
    if not isinstance(operation_id, str) or not 1 <= len(operation_id) <= 80:
        raise ControlError('invalid_request')
    if expected_resource_version is not None and (type(expected_resource_version) is not int or expected_resource_version < 0):
        raise ControlError('invalid_request')
    version = lock(project)
    identity = digest([project, operation_id])
    request_digest = digest([request, expected_resource_version])
    rows = frappe.db.sql('select request_digest, result from `tabOperation` where name=%s for update', identity, as_dict=True)
    existing = rows[0] if rows else None
    if existing:
        if existing.request_digest != request_digest:
            raise ControlError('operation_conflict')
        return json.loads(existing.result)
    if expected_resource_version is not None and version != expected_resource_version:
        raise ControlError('version_conflict')
    result = apply()
    insert('Operation', identity, project=project, operation_id=operation_id,
           request_digest=request_digest, expected_resource_version=expected_resource_version,
           status='accepted', result=canonical(result))
    insert('Outbox', identity, project=project, operation=identity,
           topic=request['kind'], payload=canonical(result))
    frappe.db.set_value('Project', project, 'resource_version', version + 1)
    return result
