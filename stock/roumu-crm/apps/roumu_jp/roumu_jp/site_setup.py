"""最初の1回の設定: 初期設定の画面（setup wizard）を日本向けの値で済ませ、祝日の一覧を作る。

setup.sh から `bench --site frontend execute roumu_jp.site_setup.complete_setup` で呼ぶ。
"""
import datetime as _dt

import frappe

from roumu_jp.logic.holidays import all_holidays, last_covered_year

HOLIDAY_LIST = "祝日と土日"


def complete_setup(office_name="社労士事務所"):
	if frappe.db.get_single_value("System Settings", "setup_complete"):
		print("初期設定は済んでいます")
		ensure_holiday_list()
		return
	from frappe.desk.page.setup_wizard.setup_wizard import setup_complete

	today = _dt.date.today()
	fy_start = _dt.date(today.year if today.month >= 4 else today.year - 1, 4, 1)
	lang = frappe.db.get_value("Language", "ja", "language_name") or "English"
	args = {
		"language": lang, "country": "Japan", "timezone": "Asia/Tokyo", "currency": "JPY",
		"full_name": "管理者", "company_name": office_name, "company_abbr": "OFFICE",
		"chart_of_accounts": "Standard", "fy_start_date": str(fy_start),
		"fy_end_date": str(_dt.date(fy_start.year + 1, 3, 31)), "setup_demo": 0,
	}
	result = setup_complete(args)
	print("初期設定:", result)
	frappe.db.commit()
	ss = frappe.get_single("System Settings")
	ss.language = "ja"
	ss.date_format = "yyyy-mm-dd"
	ss.time_format = "HH:mm"
	ss.first_day_of_the_week = "Sunday"
	ss.save()
	ensure_holiday_list()
	frappe.db.set_value("Company", office_name, "default_holiday_list", HOLIDAY_LIST)
	frappe.db.commit()


def ensure_holiday_list():
	"""内閣府の祝日と土日を入れた休日の一覧（同梱の CSV の最初の年から最後の年まで）。"""
	if frappe.db.exists("Holiday List", HOLIDAY_LIST):
		return
	hol = all_holidays()
	first = _dt.date(max(min(hol).year, _dt.date.today().year - 1), 1, 1)
	last = _dt.date(last_covered_year(), 12, 31)
	doc = frappe.new_doc("Holiday List")
	doc.holiday_list_name = HOLIDAY_LIST
	doc.from_date, doc.to_date = first, last
	d = first
	while d <= last:
		if d in hol:
			doc.append("holidays", {"holiday_date": d, "description": hol[d], "weekly_off": 0})
		elif d.weekday() >= 5:
			doc.append("holidays", {"holiday_date": d, "description": "土曜" if d.weekday() == 5 else "日曜", "weekly_off": 1})
		d += _dt.timedelta(days=1)
	doc.insert(ignore_permissions=True)


def company_defaults(doc, method=None):
	"""顧問先を足したとき、休日の一覧が空なら「祝日と土日」を入れる。"""
	if not doc.get("default_holiday_list") and frappe.db.exists("Holiday List", HOLIDAY_LIST):
		doc.default_holiday_list = HOLIDAY_LIST
