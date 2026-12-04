"""Delete only explicit fixture identities; use primary keys to avoid scan locks."""
import frappe


def cleanup(site_uuids, projects=()):
    frappe.db.rollback()
    owned = set(projects)
    for identity in site_uuids:
        owned.update(frappe.get_all('Site Project', filters={'site_uuid':identity}, pluck='project'))
    for project in owned:
        for kind in ['Provisioning Receipt', 'Backend Credential', 'Outbox', 'Operation',
                     'Connection Intent', 'Grant', 'Execution Assignment', 'Session', 'Room', 'Site Project']:
            names = frappe.get_all(kind, filters={'project':project}, pluck='name')
            for name in names:
                frappe.db.delete(kind, {'name':name})
        frappe.db.delete('Project', {'name':project})
    frappe.db.commit()
