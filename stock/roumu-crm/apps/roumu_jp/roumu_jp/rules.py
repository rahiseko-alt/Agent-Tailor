"""顧問先（会社）の設定から、計算の決まりを作る。"""
import frappe

from roumu_jp.logic.kintai import Rules
from roumu_jp.logic.saburoku import Agreement

WEEKDAY_INDEX = {"月曜": 0, "火曜": 1, "水曜": 2, "木曜": 3, "金曜": 4, "土曜": 5, "日曜": 6}


def require_company(company):
	"""この顧問先を見られる人だけを通す。

	Frappe の「ユーザー権限（User Permission）」で顧問先（Company）を絞られた職員は、ほかの顧問先を見られない。
	HR User は Company に「選ぶ（select）」の権限しか無いため、select で確かめる（ユーザー権限は同じように効く）。
	"""
	if not company or not frappe.db.exists("Company", company):
		frappe.throw("顧問先「%s」が見つかりません。" % (company or ""))
	if not frappe.has_permission("Company", "select", doc=company):
		frappe.throw("顧問先「%s」を見る権限がありません。" % company, frappe.PermissionError)


def employee_restricted(user=None):
	"""この人が、ユーザー権限で特定の社員（Employee）だけに絞られているか。"""
	from frappe.permissions import get_user_permissions

	return bool(get_user_permissions(user or frappe.session.user).get("Employee"))


def visible_employees(company):
	"""この顧問先で見てよい社員の集合。社員で絞られていない人は None（全員）。

	勤怠の集計（36協定チェック）は SQL で読むため、社員で絞られた職員にはここで見てよい社員の行だけを渡す。
	"""
	if not employee_restricted():
		return None
	return set(frappe.get_list("Employee", filters={"company": company}, pluck="name", limit_page_length=0))


def kintai_import_permission(doc, ptype=None, user=None):
	"""勤怠の取り込みは顧問先の全員の勤怠を1つにまとめて持つため、社員で絞られた職員には開かせない。"""
	if employee_restricted(user):
		return False
	return None


def kintai_import_query(user=None):
	return "1=0" if employee_restricted(user) else ""


def kintai_child_query(user=None, doctype=None):
	"""勤怠の取り込みの子の表（月別集計・要確認）を、親を通さず直接読まれたときの絞り込み。

	Frappe は子の表を直接読むとき、親の画面単位の権限しか確かめず、親の絞り込み（会社のユーザー権限や
	permission_query_conditions）をかけない。そのため、ここで親と同じ絞り込みをかける。
	"""
	from frappe.permissions import get_user_permissions

	user = user or frappe.session.user
	if employee_restricted(user):
		return "1=0"
	companies = [p.get("doc") for p in get_user_permissions(user).get("Company", [])]
	if not companies:
		return ""
	table = "`tab%s`" % (doctype or "Roumu Kintai Monthly")
	return "%s.parent in (select name from `tabRoumu Kintai Import` where company in (%s))" % (
		table, ", ".join(frappe.db.escape(c) for c in companies))


def kintai_monthly_query(user=None):
	return kintai_child_query(user, "Roumu Kintai Monthly")


def kintai_finding_query(user=None):
	return kintai_child_query(user, "Roumu Kintai Finding")


def kintai_rules(company):
	c = frappe.get_cached_doc("Company", company)
	hours = c.get("roumu_prescribed_hours") or 8
	legal = c.get("roumu_legal_holiday") or "日曜"
	closing = c.get("roumu_closing_day") or "末日"
	return Rules(
		prescribed_minutes=int(round(float(hours) * 60)),
		weekly_limit_minutes=2640 if (c.get("roumu_weekly_limit") or "").startswith("44") else 2400,
		legal_holiday_weekday=WEEKDAY_INDEX.get(legal),
		week_start_weekday=WEEKDAY_INDEX.get(c.get("roumu_week_start") or "日曜", 6),
		closing_day=0 if closing == "末日" else int(closing),
	)


def describe(company, rules):
	inv = {v: k for k, v in WEEKDAY_INDEX.items()}
	return "所定労働時間 %d:%02d／週の法定労働時間 %d時間／法定休日 %s／週の始まり %s／締め日 %s" % (
		rules.prescribed_minutes // 60, rules.prescribed_minutes % 60, rules.weekly_limit_minutes // 60,
		inv.get(rules.legal_holiday_weekday, "決めていない"), inv[rules.week_start_weekday],
		"末日" if rules.closing_day == 0 else "%d日" % rules.closing_day)


def agreement(company):
	c = frappe.get_cached_doc("Company", company)
	return Agreement(
		monthly_limit=int(c.get("roumu_36_monthly") or 45) * 60,
		yearly_limit=int(c.get("roumu_36_yearly") or 360) * 60,
		special=bool(c.get("roumu_36_special")),
		special_yearly_limit=int(c.get("roumu_36_special_yearly") or 720) * 60,
		special_times=int(c.get("roumu_36_special_times") or 6),
		special_monthly_limit=int(c.get("roumu_36_special_monthly") or 0) * 60,
	)
