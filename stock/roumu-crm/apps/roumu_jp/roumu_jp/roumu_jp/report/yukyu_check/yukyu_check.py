"""有給5日チェック: 入社日と週の所定日数から付与日数を出し、年5日を取れているかを見る。"""
import frappe
from frappe.utils import add_days, add_months, getdate, today

from roumu_jp.logic import yukyu
from roumu_jp.rules import require_company
from roumu_jp.setup import PAID_LEAVE


def leave_type_of(company):
	return frappe.db.get_value("Company", company, "roumu_paid_leave_type") or PAID_LEAVE


def _leave_apps(employee, lt, start, end):
	"""承認済みの休暇の申請のうち、start〜end に1日でもかかるもの [(始まり, 終わり, 日数, 半日, 半日の日)]。"""
	return [(getdate(a.from_date), getdate(a.to_date), a.total_leave_days, a.half_day, a.half_day_date)
			for a in frappe.get_all("Leave Application", {
				"employee": employee, "leave_type": lt, "status": "Approved", "docstatus": 1,
				"from_date": ["<=", end], "to_date": [">=", start]},
				["from_date", "to_date", "total_leave_days", "half_day", "half_day_date"])]


def _count(employee, lt, a, b, half_day, half_day_date):
	"""a〜b の休暇の日数（休日を除く。Frappe HR と同じ数え方）。数えられなければ None。"""
	half = 1 if half_day and half_day_date and a <= getdate(half_day_date) <= b else 0
	try:
		from hrms.hr.doctype.leave_application.leave_application import get_number_of_leave_days
		return get_number_of_leave_days(employee, lt, a, b, half, half_day_date if half else None)
	except Exception:
		return None


def _taken(employee, lt, start, end, as_of):
	"""期間 start〜end の中で、基準日までに取った日数と、基準日より後の予定の日数。

	期間や基準日をまたぐ休暇は、その中の分だけを休日を除いて数える（数えられなければ暦の割合で、0.5日単位の切り捨て）。
	返り値: (取得, 予定, 推定あり)。推定ありのときは年5日を決めない（要確認）。
	"""
	taken = planned = 0
	estimated = []
	for f, t, days, half_day, half_day_date in _leave_apps(employee, lt, start, end):
		count = lambda x, y, h=half_day, hd=half_day_date: _count(employee, lt, x, y, h, hd)
		a, b = yukyu.split_taken(yukyu.clip_to_period([(f, t, days)], start, end, count, estimated), as_of, count,
								 estimated)
		taken += a
		planned += b
	return float(taken), float(planned), bool(estimated)


def _allocated_days(employee, lt, grant_date):
	"""その付与日の休暇の割り当て（記録）にある付与日数。無ければ None。"""
	v = frappe.get_list("Leave Allocation", filters={"employee": employee, "leave_type": lt, "from_date": grant_date,
													 "docstatus": 1}, pluck="new_leaves_allocated", limit_page_length=1)
	return float(v[0]) if v else None


def _past(e, lt, grant_list, as_of):
	"""過去の期間（年次有給休暇管理簿の保存期間の5年分）の年5日。未達・要確認の期間をまとめた文。

	付与日数は、休暇の割り当ての記録があればそれを使う（途中で週の所定日数が変わった人でも、その時の日数で判定する）。
	記録が無ければ今の週の所定日数で計算し、日数で対象かどうかが変わりうる人はその旨を書き添える。
	"""
	items, guessed = [], False
	for gd, days, end in yukyu.past_periods(grant_list, as_of):
		real = _allocated_days(e.name, lt, gd)
		if real is None:
			guessed = True
		p_taken, _, p_est = _taken(e.name, lt, gd, end, as_of)
		items.append((gd, real if real is not None else days, p_taken, p_est))
	text = yukyu.past_summary(items, as_of)
	if guessed and items and (e.roumu_hours_per_week or 0) < 30 and (e.roumu_days_per_week or 0) < 5:
		text += ("／" if text else "") + "過去の付与日数は割り当ての記録が無く今の週の所定日数で計算（途中で変わったなら要確認）"
	return text


def rows_for(company, as_of):
	require_company(company)
	lt = leave_type_of(company)
	out = []
	# get_list: 見る人の権限（ユーザー権限で絞った社員など）に従う
	for e in frappe.get_list("Employee", filters={"company": company, "status": "Active"},
							 fields=["name", "employee_name", "date_of_joining", "roumu_days_per_week", "roumu_hours_per_week"],
							 order_by="name", limit_page_length=0):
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
		cur, prev = yukyu.periods(g)
		gd, days, period_end = cur
		deadline = add_days(nxt[0][0], -1) if nxt else period_end
		taken, planned, est = _taken(e.name, lt, gd, deadline, as_of)
		status, remain, five_deadline = yukyu.five_day_check(gd, days, taken, as_of)
		if est and status != "対象外":
			status = "要確認（休日を除いて数えられない休暇あり。推定%s日）" % yukyu._num(taken)
		prev_status = _past(e, lt, g, as_of)
		allocated = frappe.get_list("Leave Allocation", filters={"employee": e.name, "leave_type": lt, "from_date": gd,
																 "docstatus": 1}, pluck="name", limit_page_length=1)
		row.update({"grant_date": gd, "granted": days, "taken": taken, "planned": planned,
					"five_deadline": five_deadline, "status": status, "previous": prev_status,
					"allocated": "済み" if allocated else "まだ", "_to_date": deadline})
		out.append(row)
	return out


def execute(filters=None):
	filters = frappe._dict(filters or {})
	if not filters.company:
		return columns(), []
	require_company(filters.company)
	as_of = getdate(filters.as_of or today())
	data = rows_for(filters.company, as_of)
	for r in data:
		r.pop("_to_date", None)
	return columns(), data


@frappe.whitelist()
def create_allocations(company, as_of=None):
	"""直近の付与で、まだ休暇の割り当てが無い人に割り当てを作る（作る前に画面で確かめる）。"""
	frappe.only_for(("HR Manager", "System Manager"))
	require_company(company)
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
		{"fieldname": "taken", "label": "取得日数（基準日まで）", "fieldtype": "Float", "precision": 1, "width": 110},
		{"fieldname": "planned", "label": "予定（承認済み・基準日より後）", "fieldtype": "Float", "precision": 1, "width": 110},
		{"fieldname": "five_deadline", "label": "5日の期限", "fieldtype": "Date", "width": 100},
		{"fieldname": "status", "label": "年5日", "fieldtype": "Data", "width": 120},
		{"fieldname": "previous", "label": "過去の期間の年5日（5年分）", "fieldtype": "Data", "width": 220},
		{"fieldname": "allocated", "label": "休暇の割り当て", "fieldtype": "Data", "width": 100},
		{"fieldname": "next_grant", "label": "次の付与日", "fieldtype": "Date", "width": 100},
		{"fieldname": "next_days", "label": "次の付与日数", "fieldtype": "Int", "width": 90},
	]
