"""起動した中で、見本（demo.load）の結果を確かめる。integration-test.sh から呼ぶ。"""
import frappe
from frappe.utils import getdate


def run():
	from roumu_jp.demo import CLIENT

	fails = []

	def check(ok, msg):
		print(("ok   " if ok else "FAIL ") + msg)
		if not ok:
			fails.append(msg)

	c = frappe.get_doc("Company", CLIENT)
	check(c.default_holiday_list == "祝日と土日", "顧問先に休日の一覧が入る")
	check(frappe.get_meta("Company").has_field("roumu_legal_holiday"), "顧問先に労務の項目がある")
	check(frappe.get_meta("Employee").get_field("roumu_nenkin_no").permlevel == 1, "年金の番号は責任者だけが見る")
	check(frappe.db.get_single_value("System Settings", "language") == "ja", "画面の言葉が日本語")

	imp = frappe.get_last_doc("Roumu Kintai Import", {"company": CLIENT})
	check(imp.status == "集計済み", "勤怠が集計済み（%s）" % imp.status)
	s = {r.person: r for r in imp.summary}
	check(s["E001"].overtime == "85:30" and s["E001"].over60 == "25:30" and s["E001"].holiday == "8:00",
		  "山田の時間外 85:30・60時間超 25:30・休日 8:00（%s・%s・%s）" % (s["E001"].overtime, s["E001"].over60, s["E001"].holiday))
	check(s["E003"].night == "72:00", "鈴木の深夜 72:00（%s）" % s["E003"].night)
	check(bool(s["E001"].employee), "勤怠の社員番号で社員と結び付く")
	msgs = " ".join(f.message for f in imp.findings)
	check("打刻漏れ" in msgs and "休憩が足りない" in msgs, "要確認に打刻漏れと休憩不足が出る")
	check(bool(imp.detail_file and imp.monthly_file), "日別明細と月別集計の CSV ができる")
	imp.tally()
	n = frappe.db.count("File", {"attached_to_doctype": imp.doctype, "attached_to_name": imp.name})
	check(n == 3, "集計し直しても添付が増えない（%d件）" % n)

	from roumu_jp.roumu_jp.report.saburoku_check.saburoku_check import execute as s36
	_, rows = s36({"company": CLIENT})
	check(any(r["person"] == "E001" and r["level"] == "違反" for r in rows), "36協定チェックで山田が違反")

	from roumu_jp.roumu_jp.report.yukyu_check.yukyu_check import execute as yk
	_, rows = yk({"company": CLIENT, "as_of": "2026-12-04"})
	by = {r["employee_name"]: r for r in rows}
	check(by["鈴木 一郎"].get("granted") == 5, "週3日の鈴木は比例付与で5日（%s）" % by["鈴木 一郎"].get("granted"))
	check(by["山田 太郎"].get("granted") == 20, "2019年入社の山田は20日（%s）" % by["山田 太郎"].get("granted"))

	p = frappe.get_all("Roumu Procedure", {"company": CLIENT, "kind": "健康保険・厚生年金 資格取得届"}, ["due_date", "event_date"])
	check(bool(p and p[0].due_date), "手続きに提出期限が入る")
	check(frappe.db.count("ToDo", {"reference_type": "Roumu Contact Log", "status": "Open"}) >= 1, "相談の次の対応が「やること」に入る")
	from roumu_jp.tasks import daily_reminders
	daily_reminders()
	check(frappe.db.count("ToDo", {"reference_type": "Roumu Procedure", "status": "Open"}) >= 1, "期限が近い手続きが「やること」に入る")
	from roumu_jp.roumu_jp.report.yukyu_check.yukyu_check import create_allocations
	r1 = create_allocations(CLIENT, "2025-12-04")
	r2 = create_allocations(CLIENT, "2026-12-04")
	check(not r1["failed"] and not r2["failed"] and len(r2["made"]) >= 2,
		  "有給の割り当てを2年続けて作れる（%s／%s）" % (r1, r2))
	print("すべて合格" if not fails else "落ちた: %d" % len(fails))
	if fails:
		raise SystemExit(1)
