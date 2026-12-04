"""6回目の見直し（2026-12-04、外部の監査の残り）で直した点の再発防止。

- 【要確認】だけの書類（登録番号が無いなど）は合計に入れるが、その件数と合計を別の列に出す
- CSV の式の無効化: 先頭の空白のあとの = + - @（全角も）、先頭のタブ・改行
- まとめて作る CSV は、全部書けたときだけ置き換える（途中で失敗したら1つも残さない）
"""
import csv
import shutil
import tempfile
import unittest
from decimal import Decimal
from pathlib import Path

from helpers import FIXTURES, VALID_A, core, record
from test_command import run


class UnsureRowsAreShownSeparately(unittest.TestCase):
    def records(self):
        ok = record(source_file="ok.pdf", invoice_number="1")
        no_reg = record(source_file="noreg.pdf", registration_number=None, invoice_number="2",
                        rate10_amount="20,000", rate10_tax="2,000", total="22,000")
        return ok, no_reg

    def test_included_but_counted(self):
        ok, no_reg = self.records()
        self.assertEqual(no_reg.result, core.CHECK)
        self.assertEqual(no_reg.tally_status, core.INCLUDED)
        total = core.grand_total([ok, no_reg])
        # 経理上の合計には入れたまま
        self.assertEqual(total.sums["total"], Decimal(33000))
        # 税務上確かめが要る分を別に数える
        self.assertEqual((total.unsure, total.unsure_total), (1, Decimal(22000)))

    def test_summary_columns(self):
        for column in ("うち要確認の件数", "うち要確認の合計（税込）"):
            self.assertIn(column, core.SUMMARY_VALUE_COLUMNS)
        ok, no_reg = self.records()
        header, body = core.summary_rows([core.grand_total([ok, no_reg])], "month")
        row = dict(zip(header, body[0]))
        self.assertEqual(row["合計（税込）"], "33000")
        self.assertEqual(row["うち要確認の件数"], "1")
        self.assertEqual(row["うち要確認の合計（税込）"], "22000")

    def test_held_rows_are_not_counted_twice(self):
        bad = record(source_file="bad.pdf", registration_number="T1234567890123")
        self.assertEqual(bad.tally_status, core.HELD)
        total = core.grand_total([bad])
        self.assertEqual(total.unsure, 0)

    def test_report_explains(self):
        code, stdout, _ = run("summary", FIXTURES / "sample", "--today", "2026-12-03")
        self.assertIn("うち要確認", stdout)
        self.assertIn("仕入税額控除", stdout)


class FormulaCells(unittest.TestCase):
    def test_leading_space_and_controls(self):
        for value in (" =1+1", "　=1+1", "  ＠x", " +1", " -1", "\t=1", "\r=1", "\n=1", "\tabc",
                      "＝1", "＋1", "－1", "＠a", "=1", "@a"):
            with self.subTest(value=value):
                self.assertTrue(core._safe_cell(value).startswith("'"), repr(core._safe_cell(value)))
        for value in ("山田", "1-2", "a=b", "", "  山田", "ーー"):
            with self.subTest(value=value):
                self.assertFalse(core._safe_cell(value).startswith("'"))

    def test_csv_vendor_name_with_space(self):
        r = record(vendor_name=" =HYPERLINK(\"http://example.com\")", invoice_number="\t=1")
        row = core.record_row(r)
        self.assertTrue(row[core.CSV_COLUMNS.index("取引先名")].startswith("'"))
        self.assertTrue(row[core.CSV_COLUMNS.index("請求書番号")].startswith("'"))

    def test_summary_label(self):
        row = core.TallyRow(label=" =cmd")
        header, body = core.summary_rows([row], "vendor")
        self.assertTrue(body[0][0].startswith("'"))


class AllOrNothing(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def test_failure_leaves_no_files(self):
        class Boom(Exception):
            pass

        def bad_rows():
            raise Boom()

        jobs = [(self.tmp / "a.csv", ["x"], [["1"]], True),
                (self.tmp / "b.csv", ["x"], [["2"]], True),
                (self.tmp / "c.csv", ["x"], bad_rows, True)]
        with self.assertRaises(Boom):
            core.write_csv_all(jobs)
        self.assertEqual(sorted(p.name for p in self.tmp.iterdir()), [])

    def test_existing_files_are_kept_on_failure(self):
        old = self.tmp / "a.csv"
        old.write_text("old", encoding="utf-8")

        def bad_rows():
            raise ValueError("x")

        with self.assertRaises(ValueError):
            core.write_csv_all([(old, ["x"], [["new"]], True), (self.tmp / "b.csv", ["x"], bad_rows, True)])
        self.assertEqual(old.read_text(encoding="utf-8"), "old")
        self.assertEqual(sorted(p.name for p in self.tmp.iterdir()), ["a.csv"])

    def test_success_writes_all(self):
        jobs = [(self.tmp / "a.csv", ["x"], [["1"]], True), (self.tmp / "b.csv", ["y"], [["2"]], False)]
        core.write_csv_all(jobs)
        with open(self.tmp / "a.csv", encoding="utf-8-sig", newline="") as f:
            self.assertEqual(list(csv.reader(f)), [["x"], ["1"]])
        self.assertFalse((self.tmp / "b.csv").read_bytes().startswith(b"\xef\xbb\xbf"))


if __name__ == "__main__":
    unittest.main()
