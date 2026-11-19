import frappe
from jetbridge_control.processing import schema as processing_schema

def after_migrate():
    processing_schema.migrate()
    for doctype, fields in [
        ('Site Project', ['project']),
        ('Site Project', ['site_uuid', 'environment']),
        ('Provisioning Receipt', ['mapping', 'operation_id']),
        ('Room', ['project', 'room_id']),
        ('Operation', ['project', 'operation_id']),
        ('Session', ['project', 'session_id', 'incarnation']),
        ('Grant', ['token_hash']),
        ('Execution Assignment', ['project', 'session', 'generation']),
        ('Connection Intent', ['project', 'connection_id']),
        ('Usage Generation', ['project', 'source_id', 'boot_id', 'execution_generation', 'leg_type']),
        ('Usage Sequence', ['generation', 'sequence']),
        ('Usage Finalization', ['project', 'period']),
        ('Usage Ledger Entry', ['usage_generation', 'sequence']),
    ]:
        frappe.db.add_unique(doctype, fields)

    # Metering history is append-only: hot lookups must remain scoped as it grows.
    for doctype, fields in [
        ('Session', ['project', 'room', 'incarnation']),
        ('Usage Ledger Entry', ['project', 'session']),
        ('Usage Ledger Entry', ['project', 'connection', 'leg_type', 'disposition', 'window_end']),
        ('Usage Revision', ['project', 'period', 'sealed']),
        ('Usage Finalization', ['archived_at', 'hold', 'effective_finalized_at']),
        ('Usage Evidence Archive', ['project', 'session']),
        ('Usage Quarantine Receipt', ['project', 'connection']),
        ('Usage Quarantine Receipt', ['project', 'session']),
        ('Outbox', ['delivered_at', 'topic']),
        ('Outbox', ['project']),
        ('Grant', ['project']),
        ('Backend Credential', ['project']),
        ('Webhook Event', ['room', 'delivered', 'sequence']),
        ('Webhook Event', ['delivered', 'next_at', 'lease_until']),
    ]:
        frappe.db.add_index(doctype, fields)
