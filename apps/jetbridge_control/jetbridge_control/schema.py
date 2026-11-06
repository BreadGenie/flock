import frappe

def after_migrate():
    for doctype, fields in [
        ('Room', ['project', 'room_id']),
        ('Operation', ['project', 'operation_id']),
        ('Session', ['project', 'session_id', 'incarnation']),
        ('Grant', ['token_hash']),
        ('Execution Assignment', ['project', 'session', 'generation']),
        ('Connection Intent', ['project', 'connection_id']),
        ('Usage Generation', ['project', 'source_id', 'boot_id', 'execution_generation', 'leg_type']),
        ('Usage Sequence', ['generation', 'sequence']),
        ('Usage Ledger Entry', ['usage_generation', 'sequence']),
    ]:
        frappe.db.add_unique(doctype, fields)
