"""見本のデータ（すべて架空）を入れる。試すときと、画面の確認に使う。

使い方: sh setup.sh demo
本番のデータが入っている所では使わない（同じ名前があれば足さない）。
"""
import os

import frappe
from frappe.utils import add_days, getdate, today

CLIENT = "架空商事株式会社"
SAMPLE = os.path.join(os.path.dirname(__file__), "demo_data", "kintai_sample.csv")
EMPLOYEES = [
	("E001", "太郎", "山田", "Male", "2019-04-01", 5),
	("E002", "花子", "佐藤", "Female", "2025-10-01", 5),
	("E003", "一郎", "鈴木", "Male", "2026-01-05", 3),
]


def load():
	frappe.flags.in_demo = True
	company = _company()
	emps = _employees(company)
	_procedures(company, emps)
	_contacts(company)
	_kintai(company)
	frappe.db.commit()
	print("見本を入れました:", company)


def _company():
	if not frappe.db.exists("Company", CLIENT):
		frappe.get_doc({
			"doctype": "Company", "company_name": CLIENT, "abbr": "KKS", "default_currency": "JPY", "country": "Japan",
			"roumu_contract_start": "2024-04-01", "roumu_owner": "Administrator", "roumu_contact": "総務部 高橋",
			"roumu_labor_insurance_no": "13-1-01-000000-000", "roumu_office_code": "01-カクウ",
			"roumu_prescribed_hours": 8, "roumu_legal_holiday": "日曜", "roumu_week_start": "日曜", "roumu_closing_day": "末日",
			"roumu_36_start": "2026-04-01", "roumu_36_end": "2027-03-31", "roumu_36_monthly": 45, "roumu_36_yearly": 360,
		}).insert(ignore_permissions=True)
	return CLIENT


def _employees(company):
	out = {}
	for code, first, last, gender, joined, days in EMPLOYEES:
		name = frappe.db.get_value("Employee", {"company": company, "roumu_kintai_code": code})
		if not name:
			doc = frappe.get_doc({
				"doctype": "Employee", "first_name": last, "last_name": first,  # 日本の順: 姓（first_name）→ 名（last_name）
				"gender": gender, "date_of_birth": "1990-01-01", "date_of_joining": joined, "company": company,
				"status": "Active", "roumu_kintai_code": code, "roumu_days_per_week": days,
			}).insert(ignore_permissions=True)
			name = doc.name
		out[code] = name
	return out


def _procedures(company, emps):
	if frappe.db.exists("Roumu Procedure", {"company": company}):
		return
	t = getdate(today())
	items = [
		("健康保険・厚生年金 資格取得届", "E002", add_days(t, -2), "作業中"),
		("雇用保険 資格取得届", "E002", add_days(t, -2), "未着手"),
		("健康保険・厚生年金 賞与支払届", None, add_days(t, -9), "未着手"),
		("健康保険・厚生年金 算定基礎届", None, t, "完了"),
		("36協定届", None, "%d-04-01" % (t.year + (1 if t.month >= 4 else 0)), "未着手"),
	]
	for kind, code, ev, status in items:
		frappe.get_doc({
			"doctype": "Roumu Procedure", "company": company, "employee": emps.get(code) if code else None,
			"kind": kind, "event_date": ev, "status": status, "assigned_to": "Administrator",
			"submit_to": "電子申請（e-Gov）",
		}).insert(ignore_permissions=True)


def _contacts(company):
	if frappe.db.exists("Roumu Contact Log", {"company": company}):
		return
	t = getdate(today())
	for subj, method, body, nxt, days in [
		("残業が多い社員の相談", "電話", "山田さんの時間外が月80時間を超えそう。36協定の特別条項が無い。",
		 "特別条項付きの36協定の案を送る", 3),
		("新しいパートの入社", "メール", "鈴木さん（週3日）を1月に雇った。有給の付与日数を知りたい。", "", 0),
	]:
		frappe.get_doc({
			"doctype": "Roumu Contact Log", "company": company, "subject": subj, "method": method,
			"counterpart": "総務部 高橋", "details": body, "next_action": nxt,
			"next_action_date": add_days(t, days) if nxt else None, "assigned_to": "Administrator" if nxt else None,
		}).insert(ignore_permissions=True)


def _kintai(company):
	if frappe.db.exists("Roumu Kintai Import", {"company": company}):
		return
	doc = frappe.get_doc({"doctype": "Roumu Kintai Import", "company": company, "title": "2026年11月分",
						  "csv_file": "/files/placeholder.csv"})
	with open(SAMPLE, "rb") as fp:
		content = fp.read()
	doc.flags.ignore_mandatory = True
	doc.csv_file = None
	doc.insert(ignore_permissions=True)
	f = frappe.get_doc({"doctype": "File", "file_name": "勤怠_2026年11月.csv", "attached_to_doctype": doc.doctype,
						"attached_to_name": doc.name, "attached_to_field": "csv_file",
						"content": content, "is_private": 1}).insert(ignore_permissions=True)
	doc.csv_file = f.file_url
	doc.save(ignore_permissions=True)
	doc.tally()
