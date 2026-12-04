"""勤怠の取り込み: 顧問先の勤怠 CSV を読み、月別集計と要確認を作る。"""
import os

import frappe
from frappe.model.document import Document
from frappe.utils import now_datetime

from roumu_jp.logic import csvin, employees, kintai
from roumu_jp.rules import describe, kintai_rules, require_company

DETAIL_HEADER = ["CSVの行", "社員", "日付", "曜日", "実労働", "所定内", "法定内残業", "時間外（1日8時間超）",
				 "時間外（週の上限超）", "うち月60時間超", "法定休日労働", "深夜", "時間外かつ深夜", "休日かつ深夜", "要確認"]
MONTHLY_HEADER = ["社員", "社員番号（台帳）", "期間の始まり", "期間の終わり", "出勤日数", "実労働", "所定内", "法定内残業",
				  "法定時間外", "うち月60時間超", "法定休日労働", "深夜", "時間外かつ深夜", "休日かつ深夜", "要確認の数", "数えられなかった行"]


class RoumuKintaiImport(Document):
	@frappe.whitelist()
	def tally(self):
		frappe.only_for(("HR Manager", "HR User", "System Manager"))
		require_company(self.company)
		self.check_permission("write")
		data = _read_attachment(self)
		mapping = {k: v for k, v in {
			"id": self.col_id, "person": self.col_person, "date": self.col_date,
			"start": self.col_start, "end": self.col_end, "break": self.col_break,
			"break_start": self.col_break_start, "break_end": self.col_break_end}.items() if v}
		try:
			shifts, errors, meta = csvin.to_shifts(data, mapping or None, self.year or None)
		except csvin.CsvError as e:
			frappe.throw(str(e))
		rules = kintai_rules(self.company)
		try:
			results = kintai.calculate(shifts, rules)
		except kintai.KintaiError as e:
			frappe.throw(str(e))
		monthly = kintai.monthly_summary(results, rules, unreadable=[(p, d) for _, p, d in meta["error_rows"]])
		emp, ambiguous = _employee_map(self.company)

		self.set("summary", [])
		for m in monthly:
			self.append("summary", {
				"person": m.person, "employee": emp.get(m.person), "period_start": m.period[0], "period_end": m.period[1],
				"days": m.days, "worked": kintai.fmt(m.worked), "inside": kintai.fmt(m.inside),
				"overtime": kintai.fmt(m.overtime), "over60": kintai.fmt(m.over60), "holiday": kintai.fmt(m.holiday),
				"night": kintai.fmt(m.night), "night_ot": kintai.fmt(m.night_ot), "night_holiday": kintai.fmt(m.night_holiday),
				"notes": m.notes, "incomplete": m.incomplete, "ot_minutes": m.overtime, "holiday_minutes": m.holiday,
			})
		self.set("findings", [])
		for row, msg in errors:
			self.append("findings", {"message": "読めない行: " + msg, "count": 1, "rows": str(row)})
		for f in group_findings(results):
			self.append("findings", f)
		amb = sorted({m.person for m in monthly if m.person in ambiguous})
		if amb:
			self.append("findings", {"message": "%s: %s（社員の「勤怠の社員番号」を入れると結び付きます）" % (
				employees.AMBIGUOUS_MESSAGE, "、".join(amb))})
		unknown = sorted({m.person for m in monthly if not emp.get(m.person) and m.person not in ambiguous})
		if unknown:
			self.append("findings", {"message": "社員の台帳に無い人: %s（社員の「勤怠の社員番号」か名前を合わせると結び付きます）" % "、".join(unknown)})
		self.rules_used = describe(self.company, rules)
		self.status = "読めない行あり" if errors else "集計済み"
		self.tallied_at = now_datetime()
		self.detail_file = _save_csv(self, "日別明細", "detail_file", [DETAIL_HEADER] + [_detail_row(r) for r in results if not (r.skipped and not r.notes)])
		self.monthly_file = _save_csv(self, "月別集計", "monthly_file", [MONTHLY_HEADER] + [[
			s.person, s.employee or "", s.period_start, s.period_end, s.days, s.worked,
			kintai.fmt(m.regular), s.inside, s.overtime, s.over60, s.holiday, s.night, s.night_ot, s.night_holiday, s.notes, s.incomplete]
			for s, m in zip(self.summary, monthly)])
		self.save()
		return {"people": len({m.person for m in monthly}), "findings": len(self.findings), "errors": len(errors)}


def group_findings(results):
	"""同じ人・同じ内容の要確認を1行にまとめる（件数・最初の日・CSV の行）。"""
	groups = {}
	for r in results:
		for n in r.notes:
			g = groups.setdefault((r.person, n), {"person": r.person, "message": n, "count": 0, "first_date": r.work_date, "_rows": []})
			g["count"] += 1
			g["first_date"] = min(g["first_date"], r.work_date)
			g["_rows"].append(r.row)
	out = []
	for g in groups.values():
		rows = g.pop("_rows")
		g["rows"] = "、".join(str(x) for x in rows[:20]) + ("…" if len(rows) > 20 else "")
		out.append(g)
	return sorted(out, key=lambda g: (g["person"], g["first_date"]))


def _detail_row(r):
	f = kintai.fmt
	if r.skipped:
		return [r.row, r.person, r.work_date, kintai.WEEKDAYS_JA[r.work_date.weekday()], "", "", "", "", "", "", "", "", "", "",
				" / ".join(r.notes)]
	return [r.row, r.person, r.work_date, kintai.WEEKDAYS_JA[r.work_date.weekday()], f(r.worked), f(r.regular), f(r.inside),
			f(r.daily_ot), f(r.weekly_ot), f(r.over60), f(r.holiday), f(r.night), f(r.night_ot), f(r.night_holiday),
			" / ".join(r.notes)]


def _employee_map(company):
	"""勤怠の名前・番号 → 社員。同じ名前・番号が複数の社員に当たるものは結び付けない（2つ目を返す）。

	呼ぶ前に require_company で顧問先を見る権限を確かめている。結び付けは顧問先の全員から探す。
	"""
	rows = frappe.get_all("Employee", {"company": company}, ["name", "employee_name", "roumu_kintai_code"])
	return employees.build_map([(e.name, e.employee_name, e.roumu_kintai_code) for e in rows])


def _read_attachment(doc):
	"""この取り込みに添付されたファイルだけを読む（ほかの非公開ファイルを読ませない）。"""
	if not doc.csv_file:
		frappe.throw("勤怠の CSV を添付してください。")
	mine = {"attached_to_doctype": doc.doctype, "attached_to_name": doc.name}
	name = (frappe.db.get_value("File", dict(mine, file_url=doc.csv_file))
			or frappe.db.get_value("File", dict(mine, attached_to_field="csv_file"), order_by="creation desc"))
	if not name:
		frappe.throw("勤怠の CSV は、この画面の「勤怠の CSV」の欄から添付してください。")
	f = frappe.get_doc("File", name)
	if not frappe.has_permission("File", "read", doc=f):
		frappe.throw("この CSV を読む権限がありません。", frappe.PermissionError)
	path = f.get_full_path()
	try:
		csvin.check_size(os.path.getsize(path))
	except csvin.CsvError as e:
		frappe.throw(str(e))
	with open(path, "rb") as fp:
		return fp.read()


def _save_csv(doc, kind, field, rows):
	for old in frappe.get_all("File", {"attached_to_doctype": doc.doctype, "attached_to_name": doc.name,
									   "file_name": ["like", "%s_%%" % kind]}, pluck="name"):
		frappe.delete_doc("File", old, ignore_permissions=True)
	content = csvin.write_csv([[("" if v is None else str(v)) for v in row] for row in rows])
	f = frappe.get_doc({
		"doctype": "File", "file_name": "%s_%s.csv" % (kind, doc.name), "attached_to_doctype": doc.doctype,
		"attached_to_name": doc.name, "attached_to_field": field, "content": content, "is_private": 1,
	}).insert(ignore_permissions=True)
	return f.file_url
