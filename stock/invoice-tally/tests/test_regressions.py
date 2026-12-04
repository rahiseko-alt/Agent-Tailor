"""レビューで直した点の再発防止（2026-12-03 のレビューの項目番号を各クラスに書く）。"""
import csv
import json
import unittest
from decimal import Decimal

from helpers import FIXTURES, VALID_A, VALID_B, core, levels, messages, record
from test_command import CommandTestBase, run


def cell(rec, column, for_sheets=False):
    return core.record_row(rec, for_sheets=for_sheets)[core.CSV_COLUMNS.index(column)]


class FormulaInjection(unittest.TestCase):
    """項目2: 全角の ＝ ＋ － ＠ と、先頭のタブ・改行も式として無害にする。"""

    def test_full_width_and_control_characters(self):
        for name in ("＝HYPERLINK(\"http://example.invalid\")", "＋1+1", "－2", "＠SUM(A1)", "=1+1", "−3"):
            with self.subTest(name=name):
                self.assertTrue(cell(record(vendor_name=name), "取引先名").startswith("'"))
        # 記録の文字は前後の空白を除いてから使うが、セルを作る部分そのものも先頭のタブ・改行を無害にする
        for text in ("\t=1+1", "\r=1+1", "\n=1+1", "\tサンプル"):
            with self.subTest(text=repr(text)):
                self.assertTrue(core._safe_cell(text).startswith("'"))

    def test_ordinary_names_are_unchanged(self):
        for name in ("株式会社サンプル商事", "㈱サンプル", "サンプル-商事", "(株)サンプル"):
            with self.subTest(name=name):
                self.assertEqual(cell(record(vendor_name=name), "取引先名"), name)

    def test_memo_and_invoice_number_are_guarded(self):
        rec = record(invoice_number="＝1+1", notes="=CMD()")
        self.assertTrue(cell(rec, "請求書番号").startswith("'"))
        self.assertIn("【書類のメモ】=CMD()", cell(rec, "確認メモ"))
        self.assertFalse(cell(rec, "確認メモ").startswith("="))


class OffsetsAndRenumbering(CommandTestBase):
    """項目3: 同じ番号で符号が逆なら打ち消しの組。発行日も合計も違えば番号の振り直しの疑い。"""

    def test_opposite_sign_is_an_offset_not_a_duplicate(self):
        original = record(source_file="a.pdf", invoice_number="INV-1")
        credit = record(source_file="b.pdf", invoice_number="INV-1", issue_date="2026-11-10",
                        rate10_amount="-10,000", rate10_tax="-1,000", total="-11,000")
        found = core.find_duplicates([original, credit])
        self.assertEqual([d.level for d in found], [core.OFFSET])
        self.assertFalse(found[0].is_duplicate)
        self.assertIn("返品・訂正の可能性", found[0].reason)
        core.mark_duplicates(found)
        self.assertEqual((original.result, credit.result), (core.RESULT_OK, core.RESULT_OK))

    def test_offset_alone_does_not_fail_the_run(self):
        base = json.loads((FIXTURES / "clean" / "001.json").read_text(encoding="utf-8"))
        credit = dict(base, source_file="返品.pdf", issue_date="2026-10-20", rate10_amount="-50,000",
                      rate10_tax="-5,000", total="-55,000")
        self.write("in/1.json", base)
        self.write("in/2.json", credit)
        code, stdout, _ = run("check", self.tmp / "in", "--today", "2026-12-03")
        self.assertEqual(code, 0, stdout)
        self.assertIn("重複の候補 0組", stdout)
        self.assertIn("[打ち消しの組]", stdout)
        self.assertLess(stdout.index("## メモ"), stdout.index("[打ち消しの組]"))

    def test_same_number_but_date_and_total_differ(self):
        a = record(source_file="a.pdf", invoice_number="100", issue_date="2026-10-01")
        b = record(source_file="b.pdf", invoice_number="100", issue_date="2026-11-01",
                   rate10_amount="20,000", rate10_tax="2,000", total="22,000")
        found = core.find_duplicates([a, b])
        self.assertEqual([d.level for d in found], [core.DUP_MAYBE])
        self.assertIn("番号の振り直しの可能性", found[0].reason)

    def test_same_number_and_only_one_of_date_or_total_differs_is_still_a_duplicate(self):
        a = record(source_file="a.pdf", invoice_number="100", issue_date="2026-10-01")
        b = record(source_file="b.pdf", invoice_number="100", issue_date="2026-10-02")
        self.assertEqual([d.level for d in core.find_duplicates([a, b])], [core.DUP_SURE])


class DuplicatePairsOnce(unittest.TestCase):
    """項目12: 同じ組を二度知らせない。3通の写しは1組にまとめる。"""

    def test_three_copies_are_one_group(self):
        copies = [record(source_file=f"{n}.pdf", invoice_number="INV-7") for n in range(3)]
        found = core.find_duplicates(copies)
        self.assertEqual(len(found), 1)
        self.assertEqual([r.source_file for r in found[0].records], ["0.pdf", "1.pdf", "2.pdf"])

    def test_number_match_is_not_reported_again_as_date_and_total(self):
        a = record(source_file="a.pdf", invoice_number="7")
        b = record(source_file="b.pdf", invoice_number="7")
        found = core.find_duplicates([a, b])
        self.assertEqual([d.level for d in found], [core.DUP_SURE])
        core.mark_duplicates(found)
        self.assertEqual(sum(1 for i in a.issues if i.kind == "duplicate"), 1)


class InvoiceNumberComparison(unittest.TestCase):
    """項目12: 比べるときだけ、ハイフン・空白・No.・数字の頭の0を無視する。"""

    def test_equal_keys(self):
        groups = [("INV-0012", "INV0012", "inv 0012", "ＩＮＶ－００１２", "INV-12"),
                  ("No.0012", "No 12", "#12", "0012", "12", "№12")]
        for group in groups:
            keys = {core.invoice_number_key(n) for n in group}
            self.assertEqual(len(keys), 1, (group, keys))

    def test_different_keys(self):
        self.assertNotEqual(core.invoice_number_key("INV-12"), core.invoice_number_key("INV-120"))
        self.assertNotEqual(core.invoice_number_key("A-1"), core.invoice_number_key("B-1"))

    def test_shown_value_is_unchanged(self):
        self.assertEqual(cell(record(invoice_number="No.0012"), "請求書番号"), "No.0012")

    def test_duplicate_found_across_notations(self):
        # 2回目のレビューの項目5: 書き方だけが違うときは見つけるが、【重複の疑い】にして両方の書き方を見せる
        a = record(source_file="a.pdf", invoice_number="INV-0012")
        b = record(source_file="b.pdf", invoice_number="INV0012")
        found = core.find_duplicates([a, b])
        self.assertEqual([d.level for d in found], [core.DUP_MAYBE])
        self.assertIn("INV-0012 と INV0012", found[0].reason)


class SheetsSafeText(CommandTestBase):
    """項目5: スプレッドシート向けでは、数や日付に見える請求書番号の頭に ' を付ける。"""

    def test_number_and_date_like_numbers_get_apostrophe(self):
        for number in ("0012", "2026-11", "2026/11/05", "123456789012345678", "1E5", "1,000", "12:30", "１２"):
            with self.subTest(number=number):
                rec = record(invoice_number=number)
                self.assertEqual(cell(rec, "請求書番号", for_sheets=True), "'" + number)
                self.assertEqual(cell(rec, "請求書番号"), number, "Excel 向けでは変えない")

    def test_text_numbers_are_unchanged(self):
        for number in ("INV-0012", "No.12", "A-1"):
            with self.subTest(number=number):
                self.assertEqual(cell(record(invoice_number=number), "請求書番号", for_sheets=True), number)

    def test_cli_for_sheets_and_alias(self):
        for flag in ("--for-sheets", "--no-bom"):
            with self.subTest(flag=flag):
                out = self.tmp / flag.strip("-")
                code, stdout, _ = run("run", FIXTURES / "clean", "-o", out, flag, "--today", "2026-12-03")
                self.assertEqual(code, 0)
                raw = (out / "請求書一覧.csv").read_bytes()
                self.assertFalse(raw.startswith(b"\xef\xbb\xbf"))
                with open(out / "請求書一覧.csv", encoding="utf-8", newline="") as f:
                    rows = list(csv.reader(f))
                numbers = [row[core.CSV_COLUMNS.index("請求書番号")] for row in rows[1:]]
                self.assertIn("'2026-11", numbers)
                self.assertIn("INV-2026-0101", numbers)
                self.assertIn("スプレッドシート向け", stdout)

    def test_excel_advice_in_report(self):
        code, stdout, _ = run("run", FIXTURES / "clean", "-o", self.tmp / "out", "--today", "2026-12-03")
        self.assertEqual(code, 0)
        self.assertIn("テキストまたは CSV から", stdout)
        self.assertIn("数や日付に見える請求書番号が 1件", stdout)
        self.assertIn("support.microsoft.com", stdout)


class StartFolder(CommandTestBase):
    """項目4: 同じ日のフォルダがあれば _2・_3… を作り、前の記録には触れない。"""

    def test_new_folders(self):
        parent = self.tmp / "請求書まとめ"
        code, stdout, _ = run("start", parent, "--today", "2026-12-03")
        self.assertEqual(code, 0)
        self.assertTrue((parent / "2026-12-03" / "records").is_dir())
        self.assertIn(str(parent / "2026-12-03"), stdout)
        kept = parent / "2026-12-03" / "records" / "001.json"
        kept.write_text("{}", encoding="utf-8")
        run("start", parent, "--today", "2026-12-03")
        run("start", parent, "--today", "2026-12-03")
        self.assertTrue((parent / "2026-12-03_2" / "records").is_dir())
        self.assertTrue((parent / "2026-12-03_3" / "records").is_dir())
        self.assertEqual(kept.read_text(encoding="utf-8"), "{}")


class MissingTaxInference(unittest.TestCase):
    """項目8: 税抜の書類で税額が無いときは、合計に合う端数処理を選ぶ。どれも合わなければ【誤り】。"""

    def test_picks_the_matching_method(self):
        # 12,345 × 10% = 1,234.5 → 切り捨て 1,234 / 四捨五入・切り上げ 1,235
        rec = record(rate10_amount="12,345", rate10_tax=None, total="13,580")
        self.assertEqual(rec.result, core.RESULT_OK, messages(rec))
        self.assertEqual(rec.nums["tax10"], Decimal(1235))
        self.assertIn("合計に合う「四捨五入・切り上げ」", messages(rec, core.NOTE)[0])
        rec = record(rate10_amount="12,345", rate10_tax=None, total="13,579")
        self.assertEqual(rec.nums["tax10"], Decimal(1234))
        self.assertIn("「切り捨て」", messages(rec, core.NOTE)[0])

    def test_none_match_is_one_error(self):
        rec = record(rate10_amount="12,345", rate10_tax=None, total="13,600")
        self.assertEqual(levels(rec).count(core.ERROR), 1)
        self.assertIn("どれでも合計 13,600円 に合いません", messages(rec, core.ERROR)[0])

    def test_two_rates_missing(self):
        # 10%: 1,005 → 100.5（100 か 101）、8%: 1,005 → 80.4（80 か 81）。合計 2,010 + 101 + 80 = 2,191 は四捨五入
        rec = record(rate10_amount="1,005", rate10_tax=None, rate8_amount="1,005", rate8_tax=None, total="2,191")
        self.assertEqual(rec.result, core.RESULT_OK, messages(rec))
        self.assertEqual((rec.nums["tax10"], rec.nums["tax8"]), (Decimal(101), Decimal(80)))

    def test_without_total_uses_round_down_and_says_so(self):
        rec = record(rate10_amount="12,345", rate10_tax=None, total=None)
        self.assertEqual(rec.nums["tax10"], Decimal(1234))
        self.assertIn("合計と照らし合わせられないため", " ".join(messages(rec, core.NOTE)))


class MinusSigns(unittest.TestCase):
    """項目9: 先頭の − ‐ ‑ ‒ – — ― もマイナス。"""

    def test_dash_like_minus(self):
        for mark in "−‐‑‒–—―-△▲":
            with self.subTest(mark=mark):
                self.assertEqual(core.parse_amount(f"{mark}1,000"), Decimal(-1000))

    def test_trailing_dash_is_not_minus(self):
        self.assertEqual(core.parse_amount("￥1,000−"), Decimal(1000))

    def test_double_minus_is_rejected(self):
        with self.assertRaises(core.ValueParseError):
            core.parse_amount("△-1,000")

    def test_return_with_unicode_minus(self):
        rec = record(rate10_amount="−10,000", rate10_tax="−1,000", total="−11,000")
        self.assertEqual(rec.result, core.RESULT_OK, messages(rec))


class ThousandsSeparators(unittest.TestCase):
    """項目12: カンマの位置がおかしい金額は【要確認】。"""

    def test_misplaced_commas(self):
        for written in ("1,2345", "12,34,567", ",100", "100,", "1,00"):
            with self.subTest(written=written):
                with self.assertRaises(core.ValueParseError):
                    core.parse_amount(written)
        self.assertEqual(core.parse_amount("1,234,567"), Decimal(1234567))

    def test_record_is_flagged(self):
        rec = record(total="1,1000")
        self.assertEqual(rec.result, core.CHECK)
        self.assertIn("カンマの位置", " ".join(messages(rec)))


class TallyColumn(CommandTestBase):
    """項目10: 「集計に入れたか」の列、【誤り】のまま合計に入れた件数、書類のメモ。"""

    def test_status_values(self):
        self.assertEqual(cell(record(), "集計に入れたか"), core.INCLUDED)
        self.assertEqual(cell(record(total="【要確認】"), "集計に入れたか"), core.INCOMPLETE)
        rec = record()
        rec.excluded = True
        self.assertEqual(cell(rec, "集計に入れたか"), core.EXCLUDED)

    def test_cli_column_and_report_line(self):
        out = self.tmp / "out"
        code, stdout, _ = run("run", FIXTURES / "sample", "-o", out, "--today", "2026-12-03",
                              "--exclude", "2026-10/サンプル文具_請求書_再送.pdf")
        self.assertEqual(code, 1)
        # 【誤り】のある2件は、確認済みの合計に入れず保留にする（3回目のレビューの指摘1）
        self.assertIn("保留にした書類（2件）", stdout)
        with open(out / "請求書一覧.csv", encoding="utf-8-sig", newline="") as f:
            rows = {row[0]: row for row in csv.reader(f)}
        column = core.CSV_COLUMNS.index("集計に入れたか")
        self.assertEqual(rows["ファイル名"][column], "集計に入れたか")
        self.assertEqual(rows["2026-10/サンプル文具_請求書_再送.pdf"][column], core.EXCLUDED)
        self.assertEqual(rows["2026-11/食堂_レシート.jpg"][column], core.INCOMPLETE)
        self.assertEqual(rows["2026-10/サンプル文具_請求書.pdf"][column], core.INCLUDED)
        memo = rows["2026-11/食堂_レシート.jpg"][core.CSV_COLUMNS.index("確認メモ")]
        self.assertIn("【書類のメモ】写真の下が切れていて合計が読めない", memo)


class DriveCopy(CommandTestBase):
    """項目1: ドライブに作った・直したファイルの写しと説明を docs/drive/<ドライブ上のファイル名>/ に残す。"""

    def test_copy_and_readme(self):
        source = self.write("請求書一覧.csv", "a,b\r\n1,2\r\n")
        args = ["drive-copy", source, "--name", "請求書一覧_2026-11", "--id", "FILE123",
                "--url", "https://docs.google.com/spreadsheets/d/FILE123", "--purpose", "11月分の請求書の一覧",
                "--base", self.tmp, "--today", "2026-12-03"]
        code, stdout, _ = run(*args)
        self.assertEqual(code, 0, stdout)
        folder = self.tmp / "docs" / "drive" / "請求書一覧_2026-11"
        self.assertEqual((folder / "請求書一覧_2026-11.csv").read_bytes(), source.read_bytes())
        readme = (folder / "README.md").read_text(encoding="utf-8")
        for text in ("| ドライブ上のファイル名 | 請求書一覧_2026-11 |", "| 識別番号（ID） | FILE123 |",
                     "| URL | https://docs.google.com/spreadsheets/d/FILE123 |", "| 目的 | 11月分の請求書の一覧 |",
                     "| 最後にそろえた日 | 2026-12-03 |"):
            self.assertIn(text, readme)
        # 同じファイルを直したら、写しと日付を更新する
        source.write_bytes("a,b\r\n1,3\r\n".encode("utf-8"))
        args[-1] = "2026-12-04"
        self.assertEqual(run(*args)[0], 0)
        self.assertEqual((folder / "請求書一覧_2026-11.csv").read_bytes(), source.read_bytes())
        self.assertIn("| 最後にそろえた日 | 2026-12-04 |", (folder / "README.md").read_text(encoding="utf-8"))

    def test_other_file_with_same_name_is_refused(self):
        source = self.write("a.csv", "x\r\n")
        common = ["--name", "月別集計_2026-11", "--url", "https://example.invalid", "--purpose", "月別",
                  "--base", self.tmp]
        self.assertEqual(run("drive-copy", source, "--id", "ID1", *common)[0], 0)
        code, _, stderr = run("drive-copy", source, "--id", "ID2", *common)
        self.assertEqual(code, 2)
        self.assertIn("別のファイル", stderr)

    def test_unsafe_name_characters(self):
        source = self.write("a.md", "# 記録\n")
        code, _, _ = run("drive-copy", source, "--name", "改善の記録/2026:12", "--id", "X", "--url", "u",
                         "--purpose", "p", "--base", self.tmp)
        self.assertEqual(code, 0)
        self.assertTrue((self.tmp / "docs" / "drive" / "改善の記録_2026_12" / "改善の記録_2026_12.md").is_file())


class UnchangedFixtures(unittest.TestCase):
    def test_valid_numbers_still_valid(self):
        for number in (VALID_A, VALID_B):
            self.assertEqual(core.check_registration(number)[2], [])


if __name__ == "__main__":
    unittest.main()
