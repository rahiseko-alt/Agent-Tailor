"""毎日の見回り: 期限が近い・過ぎた手続きを担当の「やること（ToDo）」に入れ、表示の「期限まで」を更新する。"""
import frappe
from frappe.desk.form.assign_to import add as assign
from frappe.utils import add_days, getdate, today

from roumu_jp.roumu_jp.doctype.roumu_procedure.roumu_procedure import label

SOON_DAYS = 7


def daily_reminders():
	limit = add_days(today(), SOON_DAYS)
	for p in frappe.get_all("Roumu Procedure", {"status": ["in", ["未着手", "作業中"]]},
							["name", "company", "kind", "employee_name", "due_date", "assigned_to", "status", "days_left"]):
		new = label(p)
		if new != p.days_left:
			frappe.db.set_value("Roumu Procedure", p.name, "days_left", new, update_modified=False)
		if not (p.due_date and p.assigned_to) or getdate(p.due_date) > getdate(limit):
			continue
		if frappe.db.exists("ToDo", {"reference_type": "Roumu Procedure", "reference_name": p.name,
									 "allocated_to": p.assigned_to, "status": "Open"}):
			continue
		frappe.db.savepoint("roumu_assign")
		try:
			assign({
				"assign_to": [p.assigned_to], "doctype": "Roumu Procedure", "name": p.name, "date": p.due_date,
				"description": "%s %s %s（期限 %s）" % (p.company, p.kind, p.employee_name or "", p.due_date),
			})
		except Exception:  # 1件が失敗しても残りは続ける（途中まで書いた分は戻し、記録はエラーログに残る）
			frappe.db.rollback(save_point="roumu_assign")
			frappe.log_error("手続きの担当付けに失敗: %s" % p.name)
	frappe.db.commit()
