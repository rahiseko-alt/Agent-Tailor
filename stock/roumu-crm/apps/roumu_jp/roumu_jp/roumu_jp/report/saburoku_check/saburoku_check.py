"""36協定チェック: 勤怠の取り込みの月別集計から、時間外の上限を超えた・近い人を出す。"""
import frappe
from frappe.utils import add_months, add_days, getdate

from roumu_jp.logic import kintai, saburoku
from roumu_jp.rules import agreement, require_company, visible_employees

INCOMPLETE = "勤怠に欠けがあるため要確認（打刻漏れ・読めない行 %d 件。この月の時間は実際より少ないかもしれません）"


def execute(filters=None):
	filters = frappe._dict(filters or {})
	if not filters.company:
		return columns(), []
	require_company(filters.company)
	if not frappe.has_permission("Roumu Kintai Import", "read"):
		frappe.throw("勤怠の取り込みを見る権限がありません。", frappe.PermissionError)
	start = getdate(filters.from_date or frappe.db.get_value("Company", filters.company, "roumu_36_start")
					or "%s-01-01" % getdate().year)
	end = add_days(add_months(start, 12), -1)
	rows = frappe.db.sql("""
		select m.person, m.employee, m.period_start, m.period_end, m.ot_minutes, m.holiday_minutes, m.incomplete, i.modified, m.parent
		from `tabRoumu Kintai Monthly` m join `tabRoumu Kintai Import` i on i.name = m.parent
		where i.company = %s and i.status != '下書き' and m.period_end between %s and %s
		order by i.modified""", (filters.company, add_months(start, -5), end), as_dict=True)
	vis = visible_employees(filters.company)
	if vis is not None:  # 社員で絞られた職員には、見てよい社員の行だけ（台帳に結び付かない行は出さない）
		rows = [r for r in rows if r.employee in vis]
	latest, dup = {}, set()
	for r in rows:  # 同じ人・同じ期間が何回も取り込まれたら、新しい方を使う（「注意」に出す）
		# 台帳の社員に結び付いた行は社員でまとめる（CSV の書き方が「氏名だけ」から「社員番号あり」に変わっても同じ人として数える）
		key = ("社員", r.employee) if r.employee else ("勤怠", r.person)
		old = latest.get((key, r.period_end))
		if old and (old.parent != r.parent or old.person != r.person):
			dup.add((key, r.period_end))
		latest[(key, r.period_end)] = r
	people = {}
	for (key, _), r in sorted(latest.items(), key=lambda x: x[1].period_end):
		people.setdefault(key, []).append(r)
	a = agreement(filters.company)
	data, setting = [], []
	for key, months in sorted(people.items(), key=lambda x: (x[1][-1].person, x[0])):
		prior = [m for m in months if m.period_end < start]
		months = [m for m in months if m.period_end >= start]
		if not months:
			continue
		found = saburoku.check([_month(m) for m in months], a, prior=[_month(m) for m in prior])
		for x in found:
			if x.month is None and x.message not in setting:
				setting.append(x.message)
		for m in months:
			if m.incomplete:
				found.append(saburoku.Finding("注意", str(m.period_end), INCOMPLETE % m.incomplete))
			if (key, m.period_end) in dup:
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
				"person": m.person, "employee": m.employee, "period": "%s〜%s" % (m.period_start, m.period_end),
				"overtime": kintai.fmt(m.ot_minutes), "holiday": kintai.fmt(m.holiday_minutes),
				"total": kintai.fmt(m.ot_minutes + m.holiday_minutes), "level": level,
				"message": " / ".join(x.message for x in sorted(fs, key=lambda x: x.level != "違反")),
			})
	if setting:  # 協定の設定が法律の上限を超えているときは、表の一番上に出す
		data.insert(0, {"person": "（協定の設定）", "level": "注意", "message": " / ".join(setting)})
	return columns(), data


def _month(m):
	"""(ラベル, 時間外, 休日労働, 期間の終わり, 欠けの数)。期間の終わりで、取り込みの無い月を見分ける。"""
	return (str(m.period_end), m.ot_minutes, m.holiday_minutes, getdate(m.period_end), m.incomplete or 0)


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
