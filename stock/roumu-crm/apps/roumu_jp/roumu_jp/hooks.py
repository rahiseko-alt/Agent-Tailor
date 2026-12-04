app_name = "roumu_jp"
app_title = "労務管理CRM"
app_publisher = "rahiseko-alt"
app_description = "社労士が顧問先の会社・社員・手続き・相談をまとめて管理する（日本向け）"
app_email = "rahiseko-alt@users.noreply.github.com"
app_license = "gpl-3.0"
required_apps = ["frappe/erpnext", "frappe/hrms"]

add_to_apps_screen = [
	{
		"name": "roumu_jp",
		"logo": "/assets/roumu_jp/icon.svg",
		"title": "労務管理",
		"route": "/desk/roumu",
	}
]

after_install = "roumu_jp.setup.after_install"
after_migrate = "roumu_jp.setup.after_migrate"

doctype_list_js = {"Roumu Procedure": "public/js/roumu_procedure_list.js"}

scheduler_events = {
	"daily": ["roumu_jp.tasks.daily_reminders"],
}

doc_events = {
	"Company": {"validate": "roumu_jp.site_setup.company_defaults", "after_insert": "roumu_jp.site_setup.assign_holiday_list"},
	"Employee": {"validate": "roumu_jp.site_setup.employee_kintai_code"},
}

# 社員で絞られた職員には、顧問先の全員の勤怠をまとめた「勤怠の取り込み」を見せない（rules.kintai_import_permission）
has_permission = {"Roumu Kintai Import": "roumu_jp.rules.kintai_import_permission"}
permission_query_conditions = {
	"Roumu Kintai Import": "roumu_jp.rules.kintai_import_query",
	# 子の表を直接読まれても、親と同じ範囲しか見せない
	"Roumu Kintai Monthly": "roumu_jp.rules.kintai_monthly_query",
	"Roumu Kintai Finding": "roumu_jp.rules.kintai_finding_query",
}
