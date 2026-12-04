import frappe
from frappe.model.document import Document
class Immutable(Document):
    def before_save(self):
        if not self.is_new(): frappe.throw('Usage evidence is append-only')
    def on_trash(self):
        frappe.throw('Usage evidence is append-only')
