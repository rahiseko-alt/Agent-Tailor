"""normalize_deadline.py の確認。会議の日は 2026-12-03（木）。"""
import datetime as dt
import json
import subprocess
import sys
import unittest

from support import SCRIPTS  # noqa: E402,F401

from normalize_deadline import normalize  # noqa: E402

BASE = dt.date(2026, 12, 3)  # 木曜


class DeadlineTableTest(unittest.TestCase):
    CASES = [
        # 言い方, 日付, status
        ("12/5", "2026-12-05", "ok"),
        ("12月5日", "2026-12-05", "ok"),
        ("１２／１１（金）", "2026-12-11", "ok"),
        ("12/11 (金)", "2026-12-11", "ok"),
        ("十二月十日", "2026-12-10", "ok"),
        ("2026年12月24日", "2026-12-24", "ok"),
        ("2027-01-15", "2027-01-15", "ok"),
        ("令和8年12月24日", "2026-12-24", "ok"),
        ("R9.1.15", "2027-01-15", "ok"),
        ("1/10", "2027-01-10", "ok"),  # 年をまたぐ
        ("明日", "2026-12-04", "ok"),
        ("明日中", "2026-12-04", "ok"),
        ("あす", "2026-12-04", "ok"),
        ("今日中", "2026-12-03", "ok"),
        ("本日", "2026-12-03", "ok"),
        ("明後日", "2026-12-05", "ok"),
        ("しあさって", "2026-12-06", "ok"),
        ("来週金曜", "2026-12-11", "ok"),
        ("来週の金曜日まで", "2026-12-11", "ok"),
        ("再来週月曜", "2026-12-14", "ok"),
        ("今週金曜", "2026-12-04", "ok"),
        ("金曜", "2026-12-04", "ok"),
        ("水曜日までに", "2026-12-09", "ok"),
        ("3日以内", "2026-12-06", "ok"),
        ("三日後", "2026-12-06", "ok"),
        ("2週間後", "2026-12-17", "ok"),
        ("1ヶ月以内", "2027-01-03", "ok"),
        ("5日まで", "2026-12-05", "ok"),
        ("1日まで", "2027-01-01", "ok"),  # 今月の1日は過ぎたので来月
        ("15日(火)", "2026-12-15", "ok"),
        ("来月10日", "2027-01-10", "ok"),
        ("月末", "2026-12-31", "ok"),
        ("今月末", "2026-12-31", "ok"),
        ("今月中", "2026-12-31", "ok"),
        ("来月末", "2027-01-31", "ok"),
        ("来月中", "2027-01-31", "ok"),
        ("1月末", "2027-01-31", "ok"),
        ("年内", "2026-12-31", "ok"),
        ("〆切は12/8", "2026-12-08", "ok"),
        # 解釈して決めたもの
        ("今週中", "2026-12-04", "estimated"),
        ("今週末", "2026-12-04", "estimated"),
        ("来週中", "2026-12-11", "estimated"),
        ("来週まで", "2026-12-07", "estimated"),
        ("週明け", "2026-12-07", "estimated"),
        ("来週頭", "2026-12-07", "estimated"),
        ("木曜", "2026-12-10", "estimated"),  # 会議と同じ曜日
        ("来月上旬", "2027-01-10", "estimated"),
        ("来月中旬", "2027-01-20", "estimated"),
        ("来月下旬", "2027-01-31", "estimated"),
        ("月初", "2027-01-01", "estimated"),
        ("年末", "2026-12-31", "estimated"),
        ("年度末", "2027-03-31", "estimated"),
        ("3営業日以内", "2026-12-08", "estimated"),
        ("来年1月", "2027-01-31", "estimated"),
        # 年の言葉・年の数字（レビュー1: 年を読み落とさない）
        ("来年12月5日", "2027-12-05", "ok"),
        ("来年の12/10", "2027-12-10", "ok"),
        ("翌年3月1日", "2027-03-01", "ok"),
        ("再来年1月10日", "2028-01-10", "ok"),
        ("今年12月20日", "2026-12-20", "ok"),
        ("2027年12月末", "2027-12-31", "ok"),
        ("2028年3月末", "2028-03-31", "ok"),
        ("2027年1月中", "2027-01-31", "ok"),
        ("2027年中", "2027-12-31", "ok"),
        ("来年3月末", "2027-03-31", "ok"),
        ("2027年度末", "2028-03-31", "estimated"),
        ("2026年度内", "2027-03-31", "estimated"),
        # 第N・最終の曜日（再レビュー3）。2026年12月の金曜は 4・11・18・25
        ("第2金曜", "2026-12-11", "ok"),
        ("最終金曜", "2026-12-25", "ok"),
        ("最後の金曜", "2026-12-25", "ok"),
        ("最終の金曜", "2026-12-25", "ok"),
        ("第1金曜", "2026-12-04", "ok"),  # 12月の第1金曜（12/4）はまだ来ていない
        ("12月の第1金曜", "2026-12-04", "ok"),
        ("来月の第1月曜", "2027-01-04", "ok"),
        ("今月の最終金曜", "2026-12-25", "ok"),
        ("1月の第3水曜", "2027-01-20", "ok"),
        ("2027年2月の最終月曜", "2027-02-22", "ok"),
        ("第二金曜まで", "2026-12-11", "ok"),
        ("第2週の金曜", None, "unparsed"),
        # 最終日・最後の日は月の最後の日（3回目の見直し1: 「日」を日曜と読まない）
        ("今月の最終日", "2026-12-31", "ok"),
        ("12月の最終日", "2026-12-31", "ok"),
        ("月の最終日まで", "2026-12-31", "ok"),
        ("最終日", "2026-12-31", "ok"),
        ("最後の日", "2026-12-31", "ok"),
        ("来月の最終日", "2027-01-31", "ok"),
        ("2027年2月の最終日", "2027-02-28", "ok"),
        ("最終日曜", "2026-12-27", "ok"),
        ("最終金額確定後", None, "unparsed"),
        ("第1日目", None, "unparsed"),
        ("来週の日程が決まり次第", "2026-12-07", "estimated"),  # 「来週」だけを読む。日曜にしない
        # その月に無い第N（3回目の見直し2: 黙って次の月に移さない）
        ("第5金曜", None, "unparsed"),
        ("今月の第5金曜", None, "unparsed"),
        ("12月第2週まで", None, "unparsed"),
        # 年度（再レビュー4）。2026-12-03 は 2026年度（2026年4月〜2027年3月）
        ("今年度末", "2027-03-31", "estimated"),
        ("年度内", "2027-03-31", "estimated"),
        ("来年度末", "2028-03-31", "estimated"),
        ("翌年度末", "2028-03-31", "estimated"),
        ("再来年度末", "2029-03-31", "estimated"),
        ("令和8年度末", "2027-03-31", "estimated"),
        ("R9年度", "2028-03-31", "estimated"),
        ("令和9年度内", "2028-03-31", "estimated"),
        ("令和9年1月15日", "2027-01-15", "ok"),
        ("令和9年3月末", "2027-03-31", "ok"),
        # 繰り返しの予定は「確定」にしない（レビュー1・再レビュー7）
        ("金曜ごと", "2026-12-04", "estimated"),
        ("金曜日ごとに", "2026-12-04", "estimated"),
        ("1日おき", None, "no_date"),
        ("2週おき", None, "no_date"),
        ("3か月ごと", None, "no_date"),
        ("隔日", None, "no_date"),
        ("毎月第2金曜", "2026-12-11", "estimated"),
        ("毎週金曜", "2026-12-04", "estimated"),
        ("隔週月曜", "2026-12-07", "estimated"),
        ("毎月10日", None, "no_date"),
        ("毎日", None, "no_date"),
        ("毎週", None, "no_date"),
        # 確かめが要るもの
        ("12月5日(金)", "2026-12-05", "mismatch"),  # 5日は土曜
        ("11/30", "2026-11-30", "past"),
        ("2026/11/20", "2026-11-20", "past"),
        ("昨日", "2026-12-02", "past"),
        ("今週月曜", "2026-11-30", "past"),
        ("先週金曜", "2026-11-27", "past"),
        ("一昨日", "2026-12-01", "past"),
    ]

    def test_table(self):
        for text, date, status in self.CASES:
            with self.subTest(text=text):
                r = normalize(text, BASE)
                self.assertEqual((r["date"], r["status"]), (date, status), r["note"])
                self.assertEqual(r["input"], text)  # 元の言い方は必ず残す
                self.assertEqual(r["needs_check"], status != "ok")


class NoDateTest(unittest.TestCase):
    def test_no_date_words(self):
        for text in ("至急", "なるはやで", "ASAP", "未定", "期限なし", "随時", "次回まで"):
            with self.subTest(text=text):
                r = normalize(text, BASE)
                self.assertEqual((r["date"], r["status"]), (None, "no_date"))
                self.assertTrue(r["needs_check"])

    def test_empty(self):
        r = normalize("", BASE)
        self.assertEqual((r["status"], r["note"]), ("no_date", "期限の記載なし"))
        self.assertEqual(normalize(None, BASE)["status"], "no_date")

    def test_unparsed(self):
        for text in ("そのうち", "例の件が片付いたら"):
            r = normalize(text, BASE)
            self.assertEqual((r["date"], r["status"]), (None, "unparsed"))

    def test_invalid_dates(self):
        for text in ("2/30", "13/1", "2026年2月29日", "11月31日"):
            with self.subTest(text=text):
                r = normalize(text, BASE)
                self.assertEqual((r["date"], r["status"]), (None, "unparsed"))
                self.assertIn("存在しない", r["note"])

    def test_ambiguous(self):
        r = normalize("来週金曜か再来週月曜", BASE)
        self.assertEqual((r["date"], r["status"]), (None, "ambiguous"))
        self.assertIn("2026-12-11", r["note"])
        self.assertIn("2026-12-14", r["note"])

    def test_same_date_twice_is_not_ambiguous(self):
        r = normalize("来週金曜（12/11）", BASE)
        self.assertEqual((r["date"], r["status"]), ("2026-12-11", "ok"))

    def test_asap_with_date_keeps_date(self):
        r = normalize("至急、明日まで", BASE)
        self.assertEqual((r["date"], r["status"]), ("2026-12-04", "ok"))
        self.assertIn("至急", r["note"])


class OptionsTest(unittest.TestCase):
    def test_next_meeting(self):
        r = normalize("次回の会議まで", BASE, dt.date(2026, 12, 10))
        self.assertEqual((r["date"], r["status"]), ("2026-12-10", "ok"))

    def test_without_base_only_full_dates(self):
        self.assertEqual(normalize("2026年12月5日", None)["date"], "2026-12-05")
        r = normalize("来週金曜", None)
        self.assertEqual((r["date"], r["status"]), (None, "unparsed"))
        self.assertIn("会議の日付", r["note"])

    def test_time(self):
        self.assertEqual(normalize("12/5 17:00", BASE)["time"], "17:00")
        self.assertEqual(normalize("明日の午後3時", BASE)["time"], "15:00")
        self.assertEqual(normalize("明日10時半まで", BASE)["time"], "10:30")
        r = normalize("1時間後", BASE)
        self.assertIsNone(r["time"])  # 「1時間」は時刻ではない

    def test_display(self):
        r = normalize("来週金曜", BASE)
        self.assertEqual(r["display"], "2026-12-11（金）")
        self.assertEqual(r["label"], "確定")

    def test_recurring_note(self):
        self.assertIn("繰り返しの予定", normalize("毎週金曜", BASE)["note"])
        self.assertIn("繰り返しの予定", normalize("毎月10日", BASE)["note"])

    def test_past_option_for_meeting_date(self):
        # 会議の日を補うとき（--past）は、今日より前のいちばん近い日にする（レビュー5）
        today = dt.date(2026, 12, 3)
        r = normalize("昨日", today, past=True)
        self.assertEqual((r["date"], r["status"]), ("2026-12-02", "ok"))  # 会議の日なので「過去の日付」にしない
        r = normalize("12月1日", today, past=True)
        self.assertEqual((r["date"], r["status"]), ("2026-12-01", "ok"))
        self.assertIn("年は基準の日から補いました", r["note"])
        self.assertEqual(normalize("先週金曜の会議", today, past=True)["date"], "2026-11-27")
        r = normalize("12月20日", today, past=True)
        self.assertEqual(r["date"], "2025-12-20")
        self.assertIn("前の年", r["note"])

    def test_past_option_weekday_only(self):
        # 再レビュー2: --past では、曜日だけの言い方を今日より後の日にしない
        today = dt.date(2026, 12, 3)  # 木曜
        for text, date in (("月曜の会議", "2026-11-30"), ("金曜", "2026-11-27"), ("木曜", "2026-11-26"),
                           ("(水)", "2026-12-02"), ("第2金曜", "2026-11-13"), ("最終金曜", "2026-11-27"),
                           ("15日の会議", "2026-11-15")):
            with self.subTest(text=text):
                r = normalize(text, today, past=True)
                self.assertEqual(r["date"], date)
                self.assertLessEqual(r["date"], today.isoformat())
        r = normalize("月曜の会議", today, past=True)
        self.assertEqual(r["status"], "estimated")
        self.assertTrue(r["needs_check"])

    def test_past_option_flags_future(self):
        r = normalize("明日", dt.date(2026, 12, 3), past=True)
        self.assertEqual((r["date"], r["status"]), ("2026-12-04", "estimated"))
        self.assertIn("より後", r["note"])

    def test_nth_weekday_missing(self):
        for text in ("12月の第5金曜", "第5金曜"):
            with self.subTest(text=text):
                r = normalize(text, BASE)
                self.assertEqual((r["date"], r["status"]), (None, "unparsed"))
                self.assertTrue(r["needs_check"])
                self.assertIn("2026年12月に第5金曜はありません", r["note"])

    def test_weekday_needs_youbi(self):
        # 「日」「金」の1文字だけでは曜日と読まない（最終日・最終金額・第1日目）
        for text in ("最終日", "最終金額確定後", "第1日目", "今月の最終日"):
            with self.subTest(text=text):
                r = normalize(text, BASE)
                self.assertNotEqual(r["date"], "2026-12-27")
                self.assertNotEqual(r["date"], "2026-12-25")

    def test_leap_year_rolls_forward(self):
        r = normalize("2/29", dt.date(2027, 12, 1))
        self.assertEqual(r["date"], "2028-02-29")


class CliTest(unittest.TestCase):
    def run_cli(self, *args, stdin=None):
        return subprocess.run([sys.executable, str(SCRIPTS / "normalize_deadline.py"), *args],
                              input=stdin, capture_output=True)

    def test_arguments(self):
        proc = self.run_cli("--base-date", "2026-12-03", "来週金曜", "月末")
        self.assertEqual(proc.returncode, 0)
        rows = [json.loads(x) for x in proc.stdout.decode("utf-8").splitlines()]
        self.assertEqual([r["date"] for r in rows], ["2026-12-11", "2026-12-31"])

    def test_stdin_text(self):
        proc = self.run_cli("--base-date", "2026/12/03", "--to", "text", stdin="明日\n\n至急\n".encode("utf-8"))
        self.assertEqual(proc.returncode, 0)
        lines = proc.stdout.decode("utf-8").splitlines()
        self.assertEqual(len(lines), 2)
        self.assertTrue(lines[0].startswith("明日 → 2026-12-04（金）"))
        self.assertIn("要確認", lines[1])

    def test_bad_base_date(self):
        proc = self.run_cli("--base-date", "12月3日", "明日")
        self.assertEqual(proc.returncode, 2)
        self.assertIn("2026-12-03 の形", proc.stderr.decode("utf-8"))


if __name__ == "__main__":
    unittest.main()
