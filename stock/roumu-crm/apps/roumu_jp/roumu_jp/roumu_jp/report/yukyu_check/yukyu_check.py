"""有給5日チェック: 入社日と週の所定日数から付与日数を出し、年5日を取れているかを見る。"""
import frappe
from frappe.utils import add_days, add_months, getdate, today

from roumu_jp.logic import yukyu
from roumu_jp.setup import PAID_LEAVE


def leave_type_of(company):
	return frappe.db.get_value("Company", company, "roumu_paid_leave_type") or PAID_LEAVE


def rows_for(company, as_of):
	lt = leave_type_of(company)
	out = []
	for e in frappe.get_all("Employee", {"company": company, "status": "Active"},
							["name", "employee_name", "date_of_joining", "roumu_days_per_week", "roumu_hours_per_week"],
							order_by="name"):
		if not e.date_of_joining:
			out.append({"employee": e.name, "employee_name": e.employee_name, "status": "入社日が空です"})
			continue
		try:
			g = yukyu.grants(getdate(e.date_of_joining), as_of, e.roumu_days_per_week, e.roumu_hours_per_week)
			nxt = yukyu.grants(getdate(e.date_of_joining), getdate("2100-01-01"), e.roumu_days_per_week,
							   e.roumu_hours_per_week)[len(g):len(g) + 1]
		except yukyu.MissingDays as err:
			out.append({"employee": e.name, "employee_name": e.employee_name, "date_of_joining": e.date_of_joining,
						"status": "要確認: %s" % err})
			continue
		row = {"employee": e.name, "employee_name": e.employee_name, "date_of_joining": e.date_of_joining,
			   "days_per_week": e.roumu_days_per_week,
			   "next_grant": nxt[0][0] if nxt else None, "next_days": nxt[0][1] if nxt else None}
		if not g:
			row["status"] = "まだ付与日前"
			out.append(row)
			continue
		gd, days = g[-1]
		deadline = add_days(nxt[0][0], -1) if nxt else None
		taken = frappe.db.sql("""select coalesce(sum(total_leave_days), 0) from `tabLeave Application`
			where employee=%s and leave_type=%s and status='Approved' and docstatus=1
			and from_date between %s and %s""", (e.name, lt, gd, deadline or as_of))[0][0]
		status, remain, five_deadline = yukyu.five_day_check(gd, days, float(taken), as_of)
		allocated = frappe.db.exists("Leave Allocation", {"employee": e.name, "leave_type": lt, "from_date": gd,
														  "docstatus": 1})
		row.update({"grant_date": gd, "granted": days, "taken": float(taken), "five_deadline": five_deadline,
					"status": status, "allocated": "済み" if allocated else "まだ", "_to_date": deadline})
		out.append(row)
	return out


def execute(filters=None):
	filters = frappe._dict(filters or {})
	if not filters.company:
		return columns(), []
	as_of = getdate(filters.as_of or today())
	data = rows_for(filters.company, as_of)
	for r in data:
		r.pop("_to_date", None)
	return columns(), data


@frappe.whitelist()
def create_allocations(company, as_of=None):
	"""直近の付与で、まだ休暇の割り当てが無い人に割り当てを作る（作る前に画面で確かめる）。"""
	frappe.only_for(("HR Manager", "System Manager"))
	lt = leave_type_of(company)
	made, failed = [], []
	for r in rows_for(company, getdate(as_of or today())):
		if r.get("allocated") != "まだ" or not r.get("granted"):
			continue
		# 期間は次の付与日の前日まで（前の年と重ねない）。使い残しは繰り越し（1年で消える＝時効2年）
		prev = frappe.db.exists("Leave Allocation", {"employee": r["employee"], "leave_type": lt, "docstatus": 1,
													 "to_date": ["<", r["grant_date"]]})
		try:
			doc = frappe.get_doc({
				"doctype": "Leave Allocation", "employee": r["employee"], "leave_type": lt,
				"from_date": r["grant_date"], "to_date": r["_to_date"] or add_days(add_months(r["grant_date"], 12), -1),
				"new_leaves_allocated": r["granted"], "carry_forward": 1 if prev else 0,
				"description": "労働基準法39条の付与（労務管理CRM が作成）",
			})
			doc.insert()
			doc.submit()
			frappe.db.commit()
			made.append(r["employee_name"] or r["employee"])
		except Exception as err:
			frappe.db.rollback()
			failed.append("%s: %s" % (r["employee_name"] or r["employee"], frappe.utils.strip_html(str(err))))
	return {"made": made, "failed": failed}


def columns():
	return [
		{"fieldname": "employee", "label": "社員", "fieldtype": "Link", "options": "Employee", "width": 110},
		{"fieldname": "employee_name", "label": "名前", "fieldtype": "Data", "width": 120},
		{"fieldname": "date_of_joining", "label": "入社日", "fieldtype": "Date", "width": 100},
		{"fieldname": "days_per_week", "label": "週の所定日数", "fieldtype": "Float", "precision": 1, "width": 90},
		{"fieldname": "grant_date", "label": "直近の付与日", "fieldtype": "Date", "width": 100},
		{"fieldname": "granted", "label": "付与日数", "fieldtype": "Int", "width": 80},
		{"fieldname": "taken", "label": "取得日数", "fieldtype": "Float", "precision": 1, "width": 80},
		{"fieldname": "five_deadline", "label": "5日の期限", "fieldtype": "Date", "width": 100},
		{"fieldname": "status", "label": "年5日", "fieldtype": "Data", "width": 120},
		{"fieldname": "allocated", "label": "休暇の割り当て", "fieldtype": "Data", "width": 100},
		{"fieldname": "next_grant", "label": "次の付与日", "fieldtype": "Date", "width": 100},
		{"fieldname": "next_days", "label": "次の付与日数", "fieldtype": "Int", "width": 90},
	]
