"""2回目のレビュー（2026-12-03）で直した点の再発防止。各クラスにレビューの項目番号を書く。"""
import csv
import json
import os
import re
import subprocess
import sys
import unittest
from decimal import Decimal

from helpers import FIXTURES, ROOT, VALID_A, VALID_B, core, messages, record
from test_command import SCRIPT, CommandTestBase, run

SKILL = ROOT / "skills" / "tallying-invoices" / "SKILL.md"
SPEC = ROOT / "spec.md"


def read(path):
    return path.read_text(encoding="utf-8")


class FolderListingQuery(unittest.TestCase):
    """項目1: フォルダの中は parentId で一覧し、ページを最後までたどり、ID で重ならないようにする。"""

    QUERY = "parentId = '<フォルダのID>' and trashed = false"

    def test_skill_and_spec_use_parent_id(self):
        for path in (SKILL, SPEC):
            with self.subTest(path=path.name):
                text = read(path)
                self.assertIn(self.QUERY, text)
                self.assertNotIn("in parents", text)

    def test_skill_pages_dedupes_and_asks_before_subfolders(self):
        text = read(SKILL)
        for word in ("nextPageToken", "pageToken", "excludeContentSnippets", "ID で重ならない",
                     "application/vnd.google-apps.folder"):
            with self.subTest(word=word):
                self.assertIn(word, text)
        self.assertRegex(text, r"下のフォルダ.*聞")

    def test_no_drive_wide_search_terms(self):
        # 名前や本文での検索（title・fullText）と、下の階層を全部たどる ancestors は使わない
        for word in ("title contains", "fullText", "in ancestors"):
            with self.subTest(word=word):
                self.assertNotIn(word, read(SKILL))


class DecimalPointAmounts(unittest.TestCase):
    """項目2: 小数点のあとに3桁（1.000・55.000）は桁区切りの読み違いの疑いとして止める。.0・.00 だけは通す。"""

    def test_three_digits_after_point_are_rejected(self):
        for written in ("1.000", "55.000", "1.000.000", "1,000.000", "￥12.345"):
            with self.subTest(written=written), self.assertRaises(core.ValueParseError) as caught:
                core.parse_amount(written)
            self.assertIn("桁区切り", str(caught.exception))

    def test_zero_fractions(self):
        self.assertEqual(core.parse_amount("1.0"), Decimal(1))
        self.assertEqual(core.parse_amount("1,000.00"), Decimal(1000))
        for written in ("1.5", "1.50", "1.0000"):
            with self.subTest(written=written), self.assertRaises(core.ValueParseError):
                core.parse_amount(written)

    def test_record_is_flagged_and_not_tallied(self):
        rec = record(rate10_amount="50.000", rate10_tax="5.000", total="55.000")
        self.assertEqual(rec.result, core.CHECK)
        self.assertFalse(rec.complete)
        self.assertIn("読み違えた疑い", " ".join(messages(rec)))


class FolderTerms(CommandTestBase):
    """項目3: 「作業の親フォルダ」と「今回のフォルダ」を分け、drive-copy にはいつも --base を付ける。"""

    def test_skill_uses_two_terms(self):
        text = read(SKILL)
        self.assertNotIn("作業フォルダ", text)
        for word in ("作業の親フォルダ", "今回のフォルダ", "出力のフォルダ"):
            with self.subTest(word=word):
                self.assertIn(word, text)

    def test_every_drive_copy_example_has_base(self):
        lines = [line for line in read(SKILL).splitlines() if "drive-copy <" in line]
        self.assertTrue(lines)
        for line in lines:
            with self.subTest(line=line):
                self.assertIn("--base <作業の親フォルダ>", line)

    def test_drive_copy_requires_base(self):
        source = self.write("a.csv", "x\r\n")
        code, _, stderr = run("drive-copy", source, "--name", "n", "--id", "i", "--url", "u", "--purpose", "p")
        self.assertEqual(code, 2)
        self.assertIn("--base", stderr)

    def test_start_prints_this_time_folder(self):
        code, stdout, _ = run("start", self.tmp / "請求書まとめ", "--today", "2026-12-03")
        self.assertEqual(code, 0)
        self.assertIn("今回のフォルダ:", stdout)


class Utf8Output(CommandTestBase):
    """項目4: 画面やパイプの文字コードが日本語を出せない環境（Windows など）でも、UTF-8 で出す。"""

    def run_bytes(self, *args):
        env = dict(os.environ, PYTHONIOENCODING="cp1252")
        proc = subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True, env=env)
        return proc.returncode, proc.stdout.decode("utf-8"), proc.stderr.decode("utf-8")

    def test_stdout_and_stderr_are_utf8(self):
        code, stdout, _ = self.run_bytes("number", VALID_A)
        self.assertEqual(code, 0)
        self.assertIn("形は正しく", stdout)
        code, _, stderr = self.run_bytes("check", self.tmp / "ない")
        self.assertEqual(code, 2)
        self.assertIn("入力の誤り", stderr)


class NotationDifferences(unittest.TestCase):
    """項目5: 比べるための形が同じでも書き方が違えば（1-2 と 12 など）、両方を見せて【重複の疑い】にする。"""

    def test_different_notations_are_maybe(self):
        for first, second in (("1-2", "12"), ("INV-1-0", "INV-10"), ("No.0012", "12")):
            with self.subTest(first=first, second=second):
                a = record(source_file="a.pdf", invoice_number=first)
                b = record(source_file="b.pdf", invoice_number=second)
                found = core.find_duplicates([a, b])
                self.assertEqual([d.level for d in found], [core.DUP_MAYBE])
                self.assertIn(f"{first} と {second}", found[0].reason)

    def test_same_notation_is_still_sure(self):
        for first, second in (("INV-12", "INV-12"), ("ＩＮＶ－１２", "INV-12"), ("inv-12", "INV-12")):
            with self.subTest(first=first, second=second):
                a = record(source_file="a.pdf", invoice_number=first)
                b = record(source_file="b.pdf", invoice_number=second)
                self.assertEqual([d.level for d in core.find_duplicates([a, b])], [core.DUP_SURE])


class LeadingSignMessages(unittest.TestCase):
    """項目6: 先頭の ー・かっこ・+ は、カンマではなくその印を挙げて知らせる。かっこはマイナスとみなさない。"""

    def test_messages_name_the_sign(self):
        for written, word in (("ー1,000", "長音"), ("ｰ1,000", "長音"), ("(1,000)", "かっこ"),
                              ("（1,000）", "かっこ"), ("+1,000", "プラス"), ("＋1,000", "プラス"),
                              ("1,000)", "「)」"), ("x1,000", "「x」")):
            with self.subTest(written=written), self.assertRaises(core.ValueParseError) as caught:
                core.parse_amount(written)
            self.assertIn(word, str(caught.exception))
            self.assertNotIn("カンマ", str(caught.exception))

    def test_parentheses_are_check_not_negative(self):
        rec = record(rate10_amount="(10,000)", rate10_tax="(1,000)", total="(11,000)")
        self.assertEqual(rec.result, core.CHECK)
        self.assertFalse(rec.complete)
        self.assertIn("マイナスの意味か決められません", " ".join(messages(rec)))


class SheetsMonthColumn(CommandTestBase):
    """項目7: スプレッドシート向けでは、月別集計の月（2026-10）の頭にも ' を付ける。"""

    def test_summary_rows(self):
        rows = core.tally([record(issue_date="2026-10-05")], "month") + [core.grand_total([])]
        _, sheets = core.summary_rows(rows, "month", for_sheets=True)
        _, excel = core.summary_rows(rows, "month")
        self.assertEqual([r[0] for r in sheets], ["'2026-10", "合計"])
        self.assertEqual([r[0] for r in excel], ["2026-10", "合計"])

    def test_cli(self):
        out = self.tmp / "out"
        run("run", FIXTURES / "clean", "-o", out, "--for-sheets", "--today", "2026-12-03")
        with open(out / "月別集計.csv", encoding="utf-8", newline="") as f:
            months = [row[0] for row in csv.reader(f)][1:]
        self.assertTrue(months[:-1])
        self.assertTrue(all(m.startswith("'20") for m in months[:-1]), months)


class SameRegistrationOtherNames(CommandTestBase):
    """項目8: 同じ登録番号で取引先名が違えば、名前を挙げてメモにし、取引先別の集計は名前を並べる。"""

    def test_note_and_vendor_label(self):
        a = record(source_file="a.pdf", vendor_name="株式会社サンプル商事", invoice_number="1")
        b = record(source_file="b.pdf", vendor_name="サンプル食堂 駅前店", invoice_number="2", issue_date="2026-11-02")
        variants = core.find_name_variants([a, b])
        self.assertEqual(len(variants), 1)
        core.mark_name_variants(variants)
        note = messages(a, core.NOTE)[0]
        self.assertIn("株式会社サンプル商事・サンプル食堂 駅前店", note)
        self.assertEqual(a.result, core.RESULT_OK)
        rows = core.tally([a, b], "vendor")
        self.assertEqual([(r.label, r.registration, r.count) for r in rows],
                         [("株式会社サンプル商事 / サンプル食堂 駅前店", VALID_A, 2)])

    def test_notation_only_difference_is_not_reported(self):
        a = record(source_file="a.pdf", vendor_name="株式会社サンプル商事", invoice_number="1")
        b = record(source_file="b.pdf", vendor_name="㈱サンプル商事", invoice_number="2")
        self.assertEqual(core.find_name_variants([a, b]), [])
        self.assertEqual([r.label for r in core.tally([a, b], "vendor")], ["株式会社サンプル商事"])

    def test_report_lists_the_group_once(self):
        base = {"doc_type": "領収書", "registration_number": VALID_B,
                "price_basis": "税込", "rate10_amount": "1,100", "rate10_tax": "100", "total": "1,100"}
        for n, name in enumerate(("サンプル青果店", "サンプル青果店 本店", "サンプル青果店")):
            self.write(f"in/{n}.json", dict(base, source_file=f"{n}.jpg", vendor_name=name, invoice_number=str(n),
                                            issue_date=f"2026-11-0{n + 1}"))
        code, stdout, _ = run("check", self.tmp / "in", "--today", "2026-12-03")
        self.assertEqual(code, 0, stdout)
        self.assertEqual(stdout.count("違う取引先名があります"), 1)


class ExcludedInDuplicateNotices(CommandTestBase):
    """項目9: --exclude の後は、重複の知らせで外した書類に「外し済み」と書く。片づいた組では終了コードも 0。"""

    def setUp(self):
        super().setUp()
        original = json.loads((FIXTURES / "clean" / "001.json").read_text(encoding="utf-8"))
        self.write("in/1.json", original)
        self.write("in/2.json", dict(original, source_file="再送.pdf"))

    def test_report_and_csv(self):
        out = self.tmp / "out"
        code, stdout, _ = run("run", self.tmp / "in", "-o", out, "--exclude", "再送.pdf", "--today", "2026-12-03")
        self.assertEqual(code, 0, stdout)
        self.assertIn("再送.pdf（外し済み）", stdout)
        self.assertIn("外し済みのため、二重には計上していません", stdout)
        self.assertIn("うち外し済み 1組", stdout)
        with open(out / "請求書一覧.csv", encoding="utf-8-sig", newline="") as f:
            rows = {row[0]: row for row in csv.reader(f)}
        memo = core.CSV_COLUMNS.index("確認メモ")
        self.assertIn("この書類は集計から外し済み", rows["再送.pdf"][memo])
        self.assertIn("再送.pdf（外し済み）", rows[json.loads(read(self.tmp / "in/1.json"))["source_file"]][memo])

    def test_without_exclude_is_still_a_problem(self):
        code, stdout, _ = run("check", self.tmp / "in", "--today", "2026-12-03")
        self.assertEqual(code, 1)
        self.assertNotIn("外し済み", stdout)
        self.assertIn("どれを集計から外すか決めてください", stdout)


class MemoSpacing(unittest.TestCase):
    """項目10: 確認メモの文に、余計な空白を入れない。"""

    def test_missing_tax_notes(self):
        for total in (None, "13,580"):
            rec = record(rate10_amount="12,345", rate10_tax=None, total=total)
            for message in messages(rec, core.NOTE):
                with self.subTest(total=total, message=message):
                    self.assertNotRegex(message, r"\s「|ため\s")


class PrivacyNotice(unittest.TestCase):
    """項目11: 作るものに、ドライブの写し（docs/drive/）と改善の記録.md を書く。"""

    def test_privacy_lists_local_copies(self):
        text = read(ROOT / "PRIVACY.md")
        made = re.search(r"\*\*作るもの\*\*.*?(?=\n- \*\*|\n\n)", text, re.S).group(0)
        self.assertIn("docs/drive/", made)
        self.assertIn("改善の記録.md", made)


if __name__ == "__main__":
    unittest.main()
