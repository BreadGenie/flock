"""Remove only this harness's rooms/config from its fixed NEW isolated test site."""
import json
import pathlib
import frappe

site='suite-adapter-review.localhost'
file=pathlib.Path(site)/'site_config.json'
if not file.is_file():raise SystemExit('Isolated site absent')
frappe.init(site=site,sites_path='.')
frappe.connect()
frappe.set_user('Administrator')
for room in frappe.get_all('Meet Room',filters={'title':'Browser isolated review'},pluck='name'):
    frappe.delete_doc('Meet Room',room,force=True)
frappe.db.commit()
frappe.destroy()
data=json.loads(file.read_text())
data.pop('meet_internal_sdk',None)
file.write_text(json.dumps(data))
