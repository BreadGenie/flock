import frappe
from frappe.model.document import Document

class UsageLedgerEntry(Document):
    def validate(self):
        if not self.is_new():
            frappe.throw("Usage ledger entries are immutable; append a revision")

    def on_trash(self):
        frappe.throw("Usage ledger entries are append-only")
