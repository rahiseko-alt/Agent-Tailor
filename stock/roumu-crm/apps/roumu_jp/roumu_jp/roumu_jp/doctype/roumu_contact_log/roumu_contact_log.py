"""相談の記録: 次の対応があれば、担当の「やること（ToDo）」に入れる。"""
import frappe
from frappe.desk.form.assign_to import add as assign
from frappe.model.document import Document


class RoumuContactLog(Document):
	def on_update(self):
		if not (self.next_action and self.assigned_to) or self.done:
			if self.done:
				close_todos(self.doctype, self.name)
			return
		if frappe.db.exists("ToDo", {"reference_type": self.doctype, "reference_name": self.name,
									 "allocated_to": self.assigned_to, "status": "Open"}):
			return
		assign({
			"assign_to": [self.assigned_to], "doctype": self.doctype, "name": self.name,
			"description": "%s: %s" % (self.company, self.next_action), "date": self.next_action_date,
		})


def close_todos(doctype, name):
	for t in frappe.get_all("ToDo", {"reference_type": doctype, "reference_name": name, "status": "Open"}, pluck="name"):
		frappe.db.set_value("ToDo", t, "status", "Closed")
