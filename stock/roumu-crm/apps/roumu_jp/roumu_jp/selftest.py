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
	check(bool(frappe.db.exists("Holiday List Assignment", {"applicable_for": "Company", "assigned_to": CLIENT, "docstatus": 1})),
		  "顧問先に休日の一覧が割り当てられる（休暇の日数を休日を除いて数えるため）")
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
	check(str(by["山田 太郎"].get("previous", "")).startswith("前の期間 未達"),
		  "山田の前の期間の年5日が未達と出る（%s）" % by["山田 太郎"].get("previous"))
	_future_leave(check, yk)
	_overlap_and_incomplete(check, s36)
	_kintai_code_unique(check)
	_saburoku_by_employee(check, s36)
	_permission(check, yk, s36)
	_employee_permission(check, s36)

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


def _future_leave(check, yk):
	"""基準日より後の承認済みの休暇は「取得」に数えず「予定」に出す。基準日をまたぐ休暇は休日を除いて分ける。"""
	from roumu_jp.demo import CLIENT

	emp = frappe.db.get_value("Employee", {"company": CLIENT, "roumu_kintai_code": "E002"})
	names = []
	for i, (f, t, days) in enumerate([("2026-11-04", "2026-11-05", 2), ("2026-12-03", "2026-12-07", 3),
									  ("2027-01-12", "2027-01-13", 2)]):
		d = frappe.get_doc({"doctype": "Leave Application", "employee": emp, "leave_type": "年次有給休暇",
							"company": CLIENT, "from_date": f, "to_date": t, "total_leave_days": days,
							"posting_date": "2026-11-01", "status": "Approved", "docstatus": 1, "half_day": 0})
		d.name = "ROUMU-SELFTEST-%d" % i
		d.db_insert()
		names.append(d.name)
	try:
		_, rows = yk({"company": CLIENT, "as_of": "2026-12-04"})
		r = {x["employee_name"]: x for x in rows}["佐藤 花子"]
		check(r.get("taken") == 4 and r.get("planned") == 3 and r.get("status") == "あと1日",
			  "基準日より後の休暇を取得に数えない（取得 %s・予定 %s・%s）" % (r.get("taken"), r.get("planned"), r.get("status")))
	finally:
		frappe.db.delete("Leave Application", {"name": ["in", names]})


def _overlap_and_incomplete(check, s36):
	"""重なった勤務は1回だけ数え、打刻漏れ・読めない行のある月は36協定チェックで要確認にする。"""
	from roumu_jp.demo import CLIENT

	text = ("社員番号,氏名,日付,出勤,退勤,休憩\n"
			"T900,試験 重複,2026/12/01,9:00,18:00,0\n"
			"T900,試験 重複,2026/12/01,17:00,20:00,0\n"
			"T900,試験 重複,2026/12/02,9:00,,0\n"
			"T900,試験 重複,2026/02/30,9:00,18:00,0\n")
	doc = frappe.get_doc({"doctype": "Roumu Kintai Import", "company": CLIENT, "title": "自己テスト"})
	doc.flags.ignore_mandatory = True
	doc.insert(ignore_permissions=True)
	try:
		f = frappe.get_doc({"doctype": "File", "file_name": "自己テスト.csv", "attached_to_doctype": doc.doctype,
							"attached_to_name": doc.name, "attached_to_field": "csv_file",
							"content": text.encode("utf-8"), "is_private": 1}).insert(ignore_permissions=True)
		doc.csv_file = f.file_url
		doc.save(ignore_permissions=True)
		doc.tally()
		m = [x for x in doc.summary if x.person == "T900"][0]
		check(m.worked == "11:00", "重なった勤務を1回だけ数える（9〜18時と17〜20時で %s）" % m.worked)
		check(m.incomplete == 2, "打刻漏れと読めない行を欠けとして数える（%s）" % m.incomplete)
		msgs = " ".join(x.message for x in doc.findings)
		check("重なって" in msgs and "ありえない日" in msgs, "要確認に重なりとありえない日付が出る")
		_, rows = s36({"company": CLIENT})
		r = [x for x in rows if x.get("person") == "T900"]
		check(bool(r) and r[0]["level"] != "問題なし" and "勤怠に欠け" in r[0]["message"],
			  "欠けのある月は36協定チェックで要確認（%s）" % (r[0] if r else "行が無い"))
	finally:
		frappe.delete_doc("Roumu Kintai Import", doc.name, ignore_permissions=True, force=True)


def _import(company, title, text):
	doc = frappe.get_doc({"doctype": "Roumu Kintai Import", "company": company, "title": title})
	doc.flags.ignore_mandatory = True
	doc.insert(ignore_permissions=True)
	f = frappe.get_doc({"doctype": "File", "file_name": title + ".csv", "attached_to_doctype": doc.doctype,
						"attached_to_name": doc.name, "attached_to_field": "csv_file",
						"content": text.encode("utf-8"), "is_private": 1}).insert(ignore_permissions=True)
	doc.csv_file = f.file_url
	doc.save(ignore_permissions=True)
	doc.tally()
	return doc


def _saburoku_by_employee(check, s36):
	"""CSV の書き方が「氏名だけ」から「社員番号あり」に変わっても、台帳の同じ社員として年の上限を数える。

	佐藤 花子に、氏名だけの CSV で 2026年4〜8月、社員番号ありの CSV で 9月〜2027年1月、毎月40時間の時間外を入れる。
	どちらか片方だけなら年200時間だが、合わせると400時間で年360時間を超える。
	"""
	import datetime as dt
	from roumu_jp.demo import CLIENT

	def rows(months, with_code):
		out = []
		for y, mo in months:
			d, n = dt.date(y, mo, 1), 0
			while n < 10:
				if d.weekday() < 5:
					out.append(("E002," if with_code else "") + "佐藤 花子,%s,9:00,22:00,60" % d.strftime("%Y/%m/%d"))
					n += 1
				d += dt.timedelta(days=1)
		return out

	a = rows([(2026, m) for m in range(4, 9)], False)
	b = rows([(2026, 9), (2026, 10), (2026, 11), (2026, 12), (2027, 1)], True)
	docs = []
	try:
		docs.append(_import(CLIENT, "自己テスト氏名だけ", "氏名,日付,出勤,退勤,休憩\n" + "\n".join(a) + "\n"))
		docs.append(_import(CLIENT, "自己テスト番号あり", "社員番号,氏名,日付,出勤,退勤,休憩\n" + "\n".join(b) + "\n"))
		emp = frappe.db.get_value("Employee", {"company": CLIENT, "roumu_kintai_code": "E002"})
		_, out = s36({"company": CLIENT})
		mine = [r for r in out if r.get("employee") == emp]
		check(any("年の上限" in (r.get("message") or "") and r.get("level") == "違反" for r in mine),
			  "書き方の違う CSV に分かれても、同じ社員の年の時間外を合わせて数える（%s 行）" % len(mine))
	finally:
		for d in docs:
			frappe.delete_doc("Roumu Kintai Import", d.name, ignore_permissions=True, force=True)


def _kintai_code_unique(check):
	from roumu_jp.demo import CLIENT

	try:
		frappe.get_doc({"doctype": "Employee", "first_name": "重複", "last_name": "試験", "gender": "Male",
						"date_of_birth": "1990-01-01", "date_of_joining": "2026-01-01", "company": CLIENT,
						"status": "Active", "roumu_kintai_code": "E001"}).insert(ignore_permissions=True)
		ok = False
	except frappe.ValidationError:
		ok = True  # 保存の前に止まるので、書いたものは無い
	check(ok, "同じ顧問先で勤怠の社員番号が重なる社員は保存できない")


def _child_rows(company_of_parent=None):
	"""子の表（月別集計）を、親を通さずに直接読む（frappe.client.get_list と同じ道）。読めなければ []。"""
	try:
		rows = frappe.get_list("Roumu Kintai Monthly", fields=["parent", "person"], parent_doctype="Roumu Kintai Import",
							   limit_page_length=0)
	except frappe.PermissionError:
		return []
	if company_of_parent:
		mine = set(frappe.get_all("Roumu Kintai Import", {"company": company_of_parent}, pluck="name"))
		rows = [r for r in rows if r.parent in mine]
	return rows


def _employee_permission(check, s36):
	"""社員で絞られた職員は、36協定チェックで見てよい社員の行だけを見て、勤怠の取り込みは開けない。"""
	from roumu_jp.demo import CLIENT

	staff = "roumu-selftest-one@example.com"
	emp = frappe.db.get_value("Employee", {"company": CLIENT, "roumu_kintai_code": "E002"})
	if not frappe.db.exists("User", staff):
		frappe.get_doc({"doctype": "User", "email": staff, "first_name": "試験担当", "send_welcome_email": 0,
						"user_type": "System User", "roles": [{"role": "HR User"}]}).insert(ignore_permissions=True)
	for allow, value in (("Company", CLIENT), ("Employee", emp)):
		if not frappe.db.exists("User Permission", {"user": staff, "allow": allow, "for_value": value}):
			frappe.get_doc({"doctype": "User Permission", "user": staff, "allow": allow, "for_value": value,
							"apply_to_all_doctypes": 1}).insert(ignore_permissions=True)
	frappe.db.commit()
	imp = frappe.get_all("Roumu Kintai Import", {"company": CLIENT}, pluck="name", limit=1)
	check(bool(_child_rows(CLIENT)), "絞られていない人は、勤怠の月別集計（子の表）を直接読める（下の検査の前提）")
	frappe.set_user(staff)
	try:
		_, rows = s36({"company": CLIENT})
		emps = {r.get("employee") for r in rows if r.get("person") != "（協定の設定）"}
		check(emps == {emp}, "社員で絞られた職員は、36協定チェックで自分の担当の社員だけを見る（%s）" % emps)
		check(bool(imp) and not frappe.has_permission("Roumu Kintai Import", "read", doc=imp[0])
			  and not frappe.get_list("Roumu Kintai Import", {"company": CLIENT}),
			  "社員で絞られた職員は、全員の勤怠をまとめた取り込みを開けない")
		check(not _child_rows(), "社員で絞られた職員は、勤怠の月別集計（子の表）を直接読んでも見られない")
	finally:
		frappe.set_user("Administrator")


def _permission(check, yk, s36):
	"""ユーザー権限でほかの顧問先に絞られた職員は、この顧問先の表を見られない。"""
	from roumu_jp.demo import CLIENT

	staff = "roumu-selftest-staff@example.com"
	other = frappe.get_all("Company", {"name": ["!=", CLIENT]}, pluck="name", limit=1)
	if not other:
		check(False, "権限の確認に使う別の顧問先が無い")
		return
	if not frappe.db.exists("User", staff):
		frappe.get_doc({"doctype": "User", "email": staff, "first_name": "試験職員", "send_welcome_email": 0,
						"user_type": "System User", "roles": [{"role": "HR User"}]}).insert(ignore_permissions=True)
	if not frappe.db.exists("User Permission", {"user": staff, "allow": "Company", "for_value": other[0]}):
		frappe.get_doc({"doctype": "User Permission", "user": staff, "allow": "Company", "for_value": other[0],
						"apply_to_all_doctypes": 1}).insert(ignore_permissions=True)
	frappe.db.commit()
	frappe.set_user(staff)
	try:
		for name, fn in (("有給5日チェック", yk), ("36協定チェック", s36)):
			try:
				fn({"company": CLIENT, "as_of": "2026-12-04"})
				ok = False
			except frappe.PermissionError:
				ok = True
			check(ok, "絞られた職員はほかの顧問先の%sを見られない" % name)
		try:
			yk({"company": other[0], "as_of": "2026-12-04"})
			s36({"company": other[0]})
			ok = True
		except frappe.PermissionError as e:
			ok = False
			print(e)
		check(ok, "絞られた職員も、許された顧問先（%s）の表は見られる" % other[0])
		check(not _child_rows(CLIENT), "絞られた職員は、ほかの顧問先の勤怠の月別集計（子の表）を直接読んでも見られない")
	finally:
		frappe.set_user("Administrator")
