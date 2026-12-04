"""4回目のレビュー（2026-12-04）で直した点の再発防止。各クラスに指摘の番号を書く。"""
import os
import unittest
from decimal import Decimal
from pathlib import Path

from helpers import ROOT, VALID_A, VALID_B, core, record
from test_command import CommandTestBase, run


def three_documents():
    """同じ名前に登録番号が2つ（A と B）。番号の無い r は p と発行日・合計が同じ。"""
    p = record(source_file="p.pdf", invoice_number="1")
    q = record(source_file="q.pdf", registration_number=VALID_B, invoice_number="2",
               rate10_amount="20,000", rate10_tax="2,000", total="22,000")
    r = record(source_file="r.pdf", registration_number=None, invoice_number="3")
    return p, q, r


class NoRegistrationWithTwoNumbers(unittest.TestCase):
    """指摘1: 同じ名前に登録番号が2つあっても、番号の無い書類をどちらの組とも比べ、二重計上を防ぐ。"""

    def test_duplicate_is_found(self):
        p, q, r = three_documents()
        found = core.find_duplicates([p, q, r])
        pairs = [{x.source_file for x in d.records} for d in found if d.is_duplicate]
        self.assertIn({"p.pdf", "r.pdf"}, pairs)

    def test_no_double_count(self):
        p, q, r = three_documents()
        records = [p, q, r]
        core.mark_duplicates(core.find_duplicates(records))
        total = core.grand_total(records)
        self.assertEqual(total.sums["total"], Decimal(22000))

    def test_order_does_not_matter(self):
        p, q, r = three_documents()
        records = [r, q, p]
        core.mark_duplicates(core.find_duplicates(records))
        self.assertEqual(core.grand_total(records).sums["total"], Decimal(22000))

    def test_no_registration_compared_with_second_number_too(self):
        # r が B の書類と同じ日・同じ合計なら、B の組と重複の疑いになる
        p, q, _ = three_documents()
        r = record(source_file="r.pdf", registration_number=None, invoice_number="3",
                   rate10_amount="20,000", rate10_tax="2,000", total="22,000")
        found = core.find_duplicates([p, q, r])
        pairs = [{x.source_file for x in d.records} for d in found if d.is_duplicate]
        self.assertIn({"q.pdf", "r.pdf"}, pairs)
        self.assertNotIn({"p.pdf", "q.pdf"}, pairs)


class OutputFileMode(CommandTestBase):
    """指摘2: 書き出したファイルは一時ファイルの 0600 のままにせず、umask に従う（ふつうは 0644）。"""

    def test_write_csv_follows_umask(self):
        old = os.umask(0o022)
        try:
            path = self.tmp / "a.csv"
            core.write_csv(path, ["a"], [["1"]])
        finally:
            os.umask(old)
        self.assertEqual(path.stat().st_mode & 0o777, 0o644)

    def test_umask_is_restored(self):
        old = os.umask(0o027)
        try:
            core.write_csv(self.tmp / "b.csv", ["a"], [["1"]])
            self.assertEqual(os.umask(0o027), 0o027)
        finally:
            os.umask(old)
        self.assertEqual((self.tmp / "b.csv").stat().st_mode & 0o777, 0o640)

    def test_command_outputs_are_readable(self):
        folder = self.tmp / "in"
        self.write("in/a.json", {"source_file": "a.pdf", "doc_type": "請求書",
                                 "vendor_name": "株式会社サンプル商事", "registration_number": VALID_A,
                                 "issue_date": "2026-11-01", "price_basis": "税抜",
                                 "rate10_amount": "10,000", "rate10_tax": "1,000", "total": "11,000"})
        old = os.umask(0o022)
        try:
            run("run", folder, "-o", self.tmp / "out", "--today", "2026-12-03")
        finally:
            os.umask(old)
        files = list((self.tmp / "out").iterdir())
        self.assertTrue(files)
        for f in files:
            self.assertEqual(f.stat().st_mode & 0o777, 0o644, f.name)


class CustomerSettingsInReadme(unittest.TestCase):
    """指摘3: 顧客に合わせて変える所を README の1か所にまとめる。"""

    def test_section_exists(self):
        text = Path(ROOT / "README.md").read_text(encoding="utf-8")
        self.assertIn("## 顧客に合わせて変える所", text)


if __name__ == "__main__":
    unittest.main()
