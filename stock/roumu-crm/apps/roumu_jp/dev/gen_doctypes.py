"""画面の表（DocType）の定義を、短い書き方から Frappe の JSON に書き出す（作る人向け）。

使い方: python3 apps/roumu_jp/dev/gen_doctypes.py
書き出し先: apps/roumu_jp/roumu_jp/roumu_jp/doctype/<名前>/<名前>.json
"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from roumu_jp.logic.deadlines import NAMES  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..", "roumu_jp", "roumu_jp", "doctype")
MODIFIED = "2026-12-05 09:00:00.000000"
PERMS = [
    {"role": "System Manager", "read": 1, "write": 1, "create": 1, "delete": 1, "report": 1, "export": 1, "print": 1, "email": 1, "share": 1},
    {"role": "HR Manager", "read": 1, "write": 1, "create": 1, "delete": 1, "report": 1, "export": 1, "print": 1, "email": 1, "share": 1},
    {"role": "HR User", "read": 1, "write": 1, "create": 1, "report": 1, "export": 1, "print": 1, "email": 1},
]


def f(name, ftype, label=None, **kw):
    d = {"fieldname": name, "fieldtype": ftype}
    if label:
        d["label"] = label
    d.update(kw)
    return d


def sec(name, label=None, **kw):
    return f(name, "Section Break", label, **kw)


def col(name):
    return f(name, "Column Break")


DOCTYPES = {
    "Roumu Procedure": dict(
        autoname="TTZ-.YYYY.-.#####", title_field="kind", sort_field="due_date", sort_order="ASC",
        search_fields="company,employee_name,kind", track_changes=1,
        fields=[
            f("company", "Link", "顧問先", options="Company", reqd=1, in_list_view=1, in_standard_filter=1),
            f("employee", "Link", "社員", options="Employee", in_standard_filter=1),
            f("employee_name", "Data", "社員の名前", fetch_from="employee.employee_name", read_only=1, in_list_view=1),
            f("kind", "Select", "手続きの種類", options="\n".join(NAMES), reqd=1, in_list_view=1, in_standard_filter=1),
            f("deadline_rule", "Data", "期限の決まり", read_only=1),
            col("cb1"),
            f("status", "Select", "状態", options="未着手\n作業中\n提出済み\n完了\n取り下げ", default="未着手", reqd=1,
              in_list_view=1, in_standard_filter=1),
            f("assigned_to", "Link", "担当", options="User", in_standard_filter=1),
            f("days_left", "Data", "期限まで", read_only=1, in_list_view=1),
            sec("sb_dates", "日付"),
            f("event_date", "Date", "発生日", description="手続きの種類ごとに、何の日を入れるかが下に出ます"),
            f("event_hint", "Data", "発生日に入れる日", read_only=1),
            col("cb2"),
            f("manual_due", "Check", "期限を手で決める"),
            f("due_date", "Date", "提出期限", read_only_depends_on="eval:!doc.manual_due", in_list_view=1),
            f("submitted_on", "Date", "提出した日"),
            f("submit_to", "Data", "提出先", description="例: ハローワーク○○、年金事務所、電子申請（e-Gov）"),
            sec("sb_notes", "メモ"),
            f("notes", "Small Text", "メモ"),
        ]),
    "Roumu Contact Log": dict(
        autoname="SDN-.YYYY.-.#####", title_field="subject", sort_field="contact_date", sort_order="DESC",
        search_fields="company,subject", track_changes=1,
        fields=[
            f("company", "Link", "顧問先", options="Company", reqd=1, in_list_view=1, in_standard_filter=1),
            f("subject", "Data", "件名", reqd=1, in_list_view=1),
            f("contact_date", "Datetime", "日時", default="Now", reqd=1, in_list_view=1),
            col("cb1"),
            f("method", "Select", "方法", options="電話\nメール\n訪問\nオンライン会議\nチャット\nその他", default="電話", in_standard_filter=1),
            f("counterpart", "Data", "先方の担当者"),
            f("employee", "Link", "関わる社員", options="Employee"),
            sec("sb_body", "内容"),
            f("details", "Text Editor", "内容"),
            sec("sb_next", "次の対応"),
            f("next_action", "Data", "次の対応"),
            f("next_action_date", "Date", "次の対応の期日", in_list_view=1),
            col("cb2"),
            f("assigned_to", "Link", "担当", options="User", in_standard_filter=1),
            f("done", "Check", "次の対応は済んだ", in_standard_filter=1),
        ]),
    "Roumu Kintai Import": dict(
        autoname="KNT-.YYYY.-.#####", title_field="title", sort_field="modified", sort_order="DESC", track_changes=1,
        fields=[
            f("company", "Link", "顧問先", options="Company", reqd=1, in_list_view=1, in_standard_filter=1),
            f("title", "Data", "名前", description="例: 2026年12月分", in_list_view=1, reqd=1),
            f("csv_file", "Attach", "勤怠の CSV", reqd=1,
              description="顧問先の勤怠システムや Excel から書き出した CSV。氏名（か社員番号）・日付・出勤・退勤・休憩の列があれば読めます"),
            f("year", "Int", "年（日付に年が無いとき）"),
            col("cb1"),
            f("status", "Select", "状態", options="下書き\n集計済み\n読めない行あり", default="下書き", read_only=1, in_list_view=1),
            f("tallied_at", "Datetime", "集計した日時", read_only=1),
            f("detail_file", "Attach", "日別明細（CSV）", read_only=1),
            f("monthly_file", "Attach", "月別集計（CSV）", read_only=1),
            sec("sb_map", "列の対応（自動で見分けられないときだけ）", collapsible=1),
            f("col_id", "Data", "社員番号の列名"),
            f("col_person", "Data", "氏名の列名"),
            f("col_date", "Data", "日付の列名"),
            col("cb2"),
            f("col_start", "Data", "出勤の列名"),
            f("col_end", "Data", "退勤の列名"),
            f("col_break", "Data", "休憩の列名"),
            f("col_break_start", "Data", "休憩開始の列名"),
            f("col_break_end", "Data", "休憩終了の列名"),
            sec("sb_sum", "月別集計"),
            f("summary", "Table", "月別集計", options="Roumu Kintai Monthly", read_only=1),
            sec("sb_find", "要確認"),
            f("findings", "Table", "要確認", options="Roumu Kintai Finding", read_only=1),
            f("rules_used", "Small Text", "使った決まり", read_only=1),
        ]),
    "Roumu Kintai Monthly": dict(
        istable=1, editable_grid=0,
        fields=[
            f("person", "Data", "社員（勤怠の名前・番号）", in_list_view=1, columns=2),
            f("employee", "Link", "社員", options="Employee"),
            f("period_start", "Date", "期間の始まり"),
            f("period_end", "Date", "期間の終わり", in_list_view=1, columns=1),
            f("days", "Int", "出勤日数", in_list_view=1, columns=1),
            f("worked", "Data", "実労働", in_list_view=1, columns=1),
            f("inside", "Data", "法定内残業"),
            f("overtime", "Data", "法定時間外", in_list_view=1, columns=1),
            f("over60", "Data", "うち月60時間超", in_list_view=1, columns=1),
            f("holiday", "Data", "法定休日労働", in_list_view=1, columns=1),
            f("night", "Data", "深夜", in_list_view=1, columns=1),
            f("night_ot", "Data", "時間外かつ深夜"),
            f("night_holiday", "Data", "休日かつ深夜"),
            f("notes", "Int", "要確認の数", in_list_view=1, columns=1),
            f("incomplete", "Int", "数えられなかった行",
              description="打刻漏れ・読めない行の数。0 でなければ、この月の合計は足りない（36協定チェックで要確認）"),
            f("ot_minutes", "Int", "法定時間外（分）", hidden=1),
            f("holiday_minutes", "Int", "法定休日労働（分）", hidden=1),
        ]),
    "Roumu Kintai Finding": dict(
        istable=1, editable_grid=0,
        fields=[
            f("person", "Data", "社員", in_list_view=1, columns=2),
            f("message", "Small Text", "内容", in_list_view=1, columns=5),
            f("count", "Int", "件数", in_list_view=1, columns=1),
            f("first_date", "Date", "最初の日", in_list_view=1, columns=1),
            f("rows", "Small Text", "CSV の行", in_list_view=1, columns=1),
        ]),
}


def build(name, spec):
    fields = spec.pop("fields")
    d = {
        "actions": [], "creation": MODIFIED, "doctype": "DocType", "engine": "InnoDB",
        "field_order": [x["fieldname"] for x in fields], "fields": fields, "index_web_pages_for_search": 0,
        "links": [], "modified": MODIFIED, "modified_by": "Administrator", "module": "Roumu JP",
        "name": name, "owner": "Administrator", "states": [],
    }
    if spec.get("istable"):
        d["permissions"] = []
    else:
        d["permissions"] = PERMS
        d["naming_rule"] = 'By "Naming Series" field' if False else "Expression (old style)"
    d.update(spec)
    d.setdefault("sort_field", "modified")
    d.setdefault("sort_order", "DESC")
    return d


def main():
    for name, spec in DOCTYPES.items():
        folder = name.lower().replace(" ", "_")
        path = os.path.join(ROOT, folder)
        os.makedirs(path, exist_ok=True)
        open(os.path.join(path, "__init__.py"), "a").close()
        with open(os.path.join(path, folder + ".json"), "w", encoding="utf-8") as fp:
            json.dump(build(name, dict(spec)), fp, ensure_ascii=False, indent=1, sort_keys=True)
            fp.write("\n")
        print("wrote", folder)


if __name__ == "__main__":
    main()
