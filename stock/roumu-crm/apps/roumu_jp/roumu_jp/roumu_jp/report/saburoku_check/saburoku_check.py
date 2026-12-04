"""36協定チェック: 勤怠の取り込みの月別集計から、時間外の上限を超えた・近い人を出す。"""
import frappe
from frappe.utils import add_months, add_days, getdate

from roumu_jp.logic import kintai, saburoku
from roumu_jp.rules import agreement


def execute(filters=None):
	filters = frappe._dict(filters or {})
	if not filters.company:
		return columns(), []
	start = getdate(filters.from_date or frappe.db.get_value("Company", filters.company, "roumu_36_start")
					or "%s-01-01" % getdate().year)
	end = add_days(add_months(start, 12), -1)
	rows = frappe.db.sql("""
		select m.person, m.employee, m.period_start, m.period_end, m.ot_minutes, m.holiday_minutes, i.modified, m.parent
		from `tabRoumu Kintai Monthly` m join `tabRoumu Kintai Import` i on i.name = m.parent
		where i.company = %s and i.status != '下書き' and m.period_end between %s and %s
		order by i.modified""", (filters.company, add_months(start, -5), end), as_dict=True)
	latest, dup = {}, set()
	for r in rows:  # 同じ人・同じ期間が何回も取り込まれたら、新しい方を使う（「注意」に出す）
		if (r.person, r.period_end) in latest and latest[(r.person, r.period_end)].parent != r.parent:
			dup.add((r.person, r.period_end))
		latest[(r.person, r.period_end)] = r
	people = {}
	for (person, _), r in sorted(latest.items(), key=lambda x: x[1].period_end):
		people.setdefault(person, []).append(r)
	a = agreement(filters.company)
	data = []
	for person, months in sorted(people.items()):
		prior = [m for m in months if m.period_end < start]
		months = [m for m in months if m.period_end >= start]
		if not months:
			continue
		found = saburoku.check([(str(m.period_end), m.ot_minutes, m.holiday_minutes) for m in months], a,
							   prior=[(str(m.period_end), m.ot_minutes, m.holiday_minutes) for m in prior])
		for m in months:
			if (person, m.period_end) in dup:
				found.append(saburoku.Finding("注意", str(m.period_end),
					"同じ月の勤怠が複数の取り込みにあり、新しい方だけを数えています（分けて取り込んだときは1つにまとめて取り込み直してください）"))
		by_month = {}
		for x in found:
			by_month.setdefault(x.month, []).append(x)
		for m in months:
			fs = by_month.get(str(m.period_end), [])
			level = "違反" if any(x.level == "違反" for x in fs) else ("注意" if fs else "問題なし")
			if filters.only_issues and level == "問題なし":
				continue
			data.append({
				"person": person, "employee": m.employee, "period": "%s〜%s" % (m.period_start, m.period_end),
				"overtime": kintai.fmt(m.ot_minutes), "holiday": kintai.fmt(m.holiday_minutes),
				"total": kintai.fmt(m.ot_minutes + m.holiday_minutes), "level": level,
				"message": " / ".join(x.message for x in sorted(fs, key=lambda x: x.level != "違反")),
			})
	return columns(), data


def columns():
	return [
		{"fieldname": "person", "label": "社員（勤怠）", "fieldtype": "Data", "width": 140},
		{"fieldname": "employee", "label": "社員", "fieldtype": "Link", "options": "Employee", "width": 120},
		{"fieldname": "period", "label": "期間", "fieldtype": "Data", "width": 190},
		{"fieldname": "overtime", "label": "法定時間外", "fieldtype": "Data", "width": 100},
		{"fieldname": "holiday", "label": "法定休日労働", "fieldtype": "Data", "width": 110},
		{"fieldname": "total", "label": "合計", "fieldtype": "Data", "width": 80},
		{"fieldname": "level", "label": "判定", "fieldtype": "Data", "width": 80},
		{"fieldname": "message", "label": "内容", "fieldtype": "Data", "width": 640},
	]
