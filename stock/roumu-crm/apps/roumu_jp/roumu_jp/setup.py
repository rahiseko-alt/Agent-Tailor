"""入れたとき・更新したときに、顧問先（会社）と社員に日本の労務の項目を足す。"""
import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

WEEKDAYS = "日曜\n月曜\n火曜\n水曜\n木曜\n金曜\n土曜"
CLOSING = "末日\n" + "\n".join(str(i) for i in range(1, 29))
PAID_LEAVE = "年次有給休暇"


def custom_fields():
	return {
		"Company": [
			dict(fieldname="roumu_tab", fieldtype="Tab Break", label="労務（顧問先）", insert_after="default_holiday_list"),
			dict(fieldname="roumu_contract_start", fieldtype="Date", label="顧問契約の開始日", insert_after="roumu_tab"),
			dict(fieldname="roumu_owner", fieldtype="Link", options="User", label="担当の社労士", insert_after="roumu_contract_start"),
			dict(fieldname="roumu_contact", fieldtype="Data", label="先方の担当者", insert_after="roumu_owner"),
			dict(fieldname="roumu_cb1", fieldtype="Column Break", insert_after="roumu_contact"),
			dict(fieldname="roumu_labor_insurance_no", fieldtype="Data", label="労働保険番号", insert_after="roumu_cb1"),
			dict(fieldname="roumu_office_code", fieldtype="Data", label="事業所整理記号（健康保険・厚生年金）", insert_after="roumu_labor_insurance_no"),
			dict(fieldname="roumu_koyo_office_no", fieldtype="Data", label="雇用保険の適用事業所番号", insert_after="roumu_office_code"),
			dict(fieldname="roumu_rules_section", fieldtype="Section Break", label="勤怠の決まり（就業規則に合わせる）", insert_after="roumu_koyo_office_no"),
			dict(fieldname="roumu_prescribed_hours", fieldtype="Float", label="1日の所定労働時間（時間）", default="8", insert_after="roumu_rules_section"),
			dict(fieldname="roumu_weekly_limit", fieldtype="Select", label="週の法定労働時間", options="40時間\n44時間（特例措置対象事業場）", default="40時間", insert_after="roumu_prescribed_hours"),
			dict(fieldname="roumu_legal_holiday", fieldtype="Select", label="法定休日の曜日", options=WEEKDAYS + "\n決めていない", default="日曜", insert_after="roumu_weekly_limit"),
			dict(fieldname="roumu_cb2", fieldtype="Column Break", insert_after="roumu_legal_holiday"),
			dict(fieldname="roumu_week_start", fieldtype="Select", label="週の始まりの曜日", options=WEEKDAYS, default="日曜", insert_after="roumu_cb2"),
			dict(fieldname="roumu_closing_day", fieldtype="Select", label="勤怠の締め日", options=CLOSING, default="末日", insert_after="roumu_week_start"),
			dict(fieldname="roumu_paid_leave_type", fieldtype="Link", options="Leave Type", label="有給の休暇の種類", default=PAID_LEAVE, insert_after="roumu_closing_day"),
			dict(fieldname="roumu_36_section", fieldtype="Section Break", label="36協定", insert_after="roumu_paid_leave_type"),
			dict(fieldname="roumu_36_start", fieldtype="Date", label="協定の起算日", insert_after="roumu_36_section"),
			dict(fieldname="roumu_36_end", fieldtype="Date", label="協定の有効期間の終わり", insert_after="roumu_36_start"),
			dict(fieldname="roumu_36_monthly", fieldtype="Int", label="時間外の上限（月・時間）", default="45", insert_after="roumu_36_end"),
			dict(fieldname="roumu_cb3", fieldtype="Column Break", insert_after="roumu_36_monthly"),
			dict(fieldname="roumu_36_yearly", fieldtype="Int", label="時間外の上限（年・時間）", default="360", insert_after="roumu_cb3"),
			dict(fieldname="roumu_36_special", fieldtype="Check", label="特別条項がある", insert_after="roumu_36_yearly"),
			dict(fieldname="roumu_36_special_yearly", fieldtype="Int", label="特別条項の年の上限（時間）", default="720", depends_on="roumu_36_special", insert_after="roumu_36_special"),
			dict(fieldname="roumu_36_special_times", fieldtype="Int", label="月の上限を超えられる回数（年）", default="6", depends_on="roumu_36_special", insert_after="roumu_36_special_yearly"),
			dict(fieldname="roumu_36_special_monthly", fieldtype="Int", label="特別条項の月の上限（時間外・時間）", depends_on="roumu_36_special", description="協定届に書いた時間（例: 75）。時間外＋休日労働の月100時間未満は別に確かめます", insert_after="roumu_36_special_times"),
		],
		"Employee": [
			dict(fieldname="roumu_section", fieldtype="Section Break", label="労務（社会保険・雇用保険）", insert_after="date_of_joining", collapsible=1),
			dict(fieldname="roumu_kintai_code", fieldtype="Data", label="勤怠の社員番号", description="顧問先の勤怠 CSV の社員番号。勤怠の集計とこの社員を結び付けます", insert_after="roumu_section"),
			dict(fieldname="roumu_days_per_week", fieldtype="Float", label="週の所定労働日数", default="5", insert_after="roumu_kintai_code"),
			dict(fieldname="roumu_hours_per_week", fieldtype="Float", label="週の所定労働時間", insert_after="roumu_days_per_week"),
			dict(fieldname="roumu_cb1", fieldtype="Column Break", insert_after="roumu_hours_per_week"),
			dict(fieldname="roumu_koyo_no", fieldtype="Data", label="雇用保険の被保険者番号", permlevel=1, insert_after="roumu_cb1"),
			dict(fieldname="roumu_nenkin_no", fieldtype="Data", label="基礎年金番号", permlevel=1, insert_after="roumu_koyo_no"),
			dict(fieldname="roumu_standard_pay", fieldtype="Currency", label="標準報酬月額", permlevel=1, insert_after="roumu_nenkin_no"),
		],
	}


def _perm_level_one():
	"""番号（permlevel 1）は HR Manager と System Manager だけが見る・直す。"""
	for role in ("HR Manager", "System Manager"):
		if not frappe.db.exists("Custom DocPerm", {"parent": "Employee", "role": role, "permlevel": 1}):
			frappe.get_doc({
				"doctype": "Custom DocPerm", "parent": "Employee", "parenttype": "DocType", "parentfield": "permissions",
				"role": role, "permlevel": 1, "read": 1, "write": 1,
			}).insert(ignore_permissions=True)


def _leave_type():
	if not frappe.db.exists("Leave Type", PAID_LEAVE):
		frappe.get_doc({
			"doctype": "Leave Type", "leave_type_name": PAID_LEAVE, "max_continuous_days_allowed": 0,
			"allow_negative": 0, "include_holiday": 0, "is_carry_forward": 1,
			"expire_carry_forwarded_leaves_after_days": 365,  # 繰り越した分は1年で消える（時効2年）
		}).insert(ignore_permissions=True)
	elif not frappe.db.get_value("Leave Type", PAID_LEAVE, "expire_carry_forwarded_leaves_after_days"):
		frappe.db.set_value("Leave Type", PAID_LEAVE, "expire_carry_forwarded_leaves_after_days", 365)


def after_install():
	after_migrate()


def after_migrate():
	create_custom_fields(custom_fields(), update=True)
	_leave_type()
	_perm_level_one()
	from roumu_jp.site_setup import assign_holiday_lists
	assign_holiday_lists()
	frappe.clear_cache()
