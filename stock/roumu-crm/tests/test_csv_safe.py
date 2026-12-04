"""書き出す CSV の数式注入の対策（safe_cell・write_csv）のテスト。データはすべて架空。"""
import csv
import io
import os
import re
import unittest

import support  # noqa: F401
from roumu_jp.logic.csvin import safe_cell, write_csv

APP = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "apps", "roumu_jp", "roumu_jp")


class SafeCellTest(unittest.TestCase):
    def test_formula_heads(self):
        for v in ["=1+1", "+SUM(A1)", "-A1", "@SUM(A1)", "＝SUM(A1)", "＋A1", "－A1", "＠A1", "−A1"]:
            self.assertEqual(safe_cell(v), "'" + v, v)

    def test_leading_spaces_then_formula(self):
        for v in [" =1+1", "  @A1", " +A1", " -A1", "　=1+1", "　　＝SUM(A1)", " 　－A1",
                  "　@cmd", " =1+1"]:
            self.assertEqual(safe_cell(v), "'" + v, repr(v))

    def test_tab_cr_lf_head(self):
        for v in ["\t=1+1", "\tふつうの文字", "\r=1+1", "\rあ", "\n=1+1"]:
            self.assertEqual(safe_cell(v), "'" + v, repr(v))

    def test_plain_numbers_stay(self):
        for v in ["-100", "+5", " -100", "　-100", "-0.5", " +3.25 ", "－100", "−100", "100", "0"]:
            self.assertEqual(safe_cell(v), v, repr(v))

    def test_ordinary_text_stays(self):
        for v in ["山田 太郎", "2026-12-01", "9:00", "残業 -1 時間", "a=b", "メモ@事務所", "", "   ", "　"]:
            self.assertEqual(safe_cell(v), v, repr(v))

    def test_non_text_stays(self):
        for v in [None, 0, -1, 1.5]:
            self.assertEqual(safe_cell(v), v)

    def test_write_csv_applies_rule_to_every_cell(self):
        rows = [["氏名", "メモ"], ["架空 一郎", "　=HYPERLINK(\"http://example.invalid\")"], ["架空 花子", " -100"],
                ["\t@A1", "＋1+2"]]
        data = write_csv(rows)
        self.assertTrue(data.startswith(b"\xef\xbb\xbf"))
        got = list(csv.reader(io.StringIO(data.decode("utf-8-sig"))))
        self.assertEqual(got[0], ["氏名", "メモ"])
        self.assertEqual(got[1][1], "'　=HYPERLINK(\"http://example.invalid\")")
        self.assertEqual(got[2][1], " -100")
        self.assertEqual(got[3], ["'\t@A1", "'＋1+2"])


class OneWriterTest(unittest.TestCase):
    """アプリが書き出す CSV は、すべて csvin.write_csv を通る（ほかに CSV を書く所を作らない）。"""

    def test_no_other_csv_writer(self):
        found = []
        for root, dirs, files in os.walk(APP):
            dirs[:] = [d for d in dirs if d != "__pycache__"]
            for name in files:
                if not name.endswith(".py"):
                    continue
                path = os.path.join(root, name)
                rel = os.path.relpath(path, APP)
                with open(path, encoding="utf-8") as f:
                    text = f.read()
                if rel == os.path.join("logic", "csvin.py"):
                    continue
                if re.search(r"csv\.(writer|DictWriter)\b", text):
                    found.append(rel)
        self.assertEqual(found, [], "csvin.write_csv を通さずに CSV を書いている所があります")

    def test_kintai_import_uses_write_csv(self):
        path = os.path.join(APP, "roumu_jp", "doctype", "roumu_kintai_import", "roumu_kintai_import.py")
        with open(path, encoding="utf-8") as f:
            text = f.read()
        self.assertIn("csvin.write_csv(", text)


if __name__ == "__main__":
    unittest.main()
