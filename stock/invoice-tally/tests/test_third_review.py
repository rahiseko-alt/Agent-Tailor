"""3回目のレビュー（2026-12-04、外部の指摘）で直した点の再発防止。各クラスに指摘の番号を書く。"""
import csv
import json
import os
import unittest
from decimal import Decimal
from pathlib import Path

from helpers import FIXTURES, ROOT, VALID_A, VALID_B, core, messages, record
from test_command import CommandTestBase, run

SKILL = ROOT / "skills" / "tallying-invoices" / "SKILL.md"
README = ROOT / "README.md"


def read(path):
    return Path(path).read_text(encoding="utf-8")


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.reader(f))


class ErrorsAreHeld(CommandTestBase):
    """指摘1: 【誤り】のある書類は、金額がそろっていても確認済みの合計に入れず「保留」として別に数える。"""

    def wrong_tax(self, **fields):
        # 税抜 100,000 の 10% は 10,000 のはずが 12,000。合計 112,000 は書類の中では合っている
        return record(rate10_amount="100,000", rate10_tax="12,000", total="112,000", **fields)

    def test_status_and_totals(self):
        rec = self.wrong_tax()
        self.assertEqual(rec.result, core.ERROR)
        self.assertEqual(rec.tally_status, core.HELD)
        total = core.grand_total([rec, record(source_file="ok.pdf", invoice_number="2")])
        self.assertEqual(total.sums["total"], Decimal(11000))
        self.assertEqual((total.count, total.held, total.held_total), (2, 1, Decimal(112000)))

    def test_confirmed_by_user_is_included(self):
        rec = self.wrong_tax()
        rec.confirmed = True
        self.assertEqual(rec.tally_status, core.INCLUDED)
        self.assertEqual(core.grand_total([rec]).sums["total"], Decimal(112000))

    def test_check_only_records_are_still_included(self):
        # 登録番号が無いだけ（金額は確か）のレシートは、保留にしない
        rec = record(registration_number=None)
        self.assertEqual(rec.result, core.CHECK)
        self.assertEqual(rec.tally_status, core.INCLUDED)

    def test_cli_summary_columns_and_report(self):
        out = self.tmp / "out"
        code, stdout, _ = run("run", FIXTURES / "sample", "-o", out, "--today", "2026-12-03",
                              "--exclude", "2026-10/サンプル文具_請求書_再送.pdf")
        self.assertEqual(code, 1)
        month = read_csv(out / "月別集計.csv")
        for column in ("保留の件数", "保留の合計（税込）", "金額不足の件数"):
            self.assertIn(column, month[0])
        rows = {row[0]: dict(zip(month[0], row)) for row in month[1:]}
        # 2026-11: 印刷（登録番号の誤り）と設計（税額の誤り）は保留。会計事務所だけが確認済み
        self.assertEqual(rows["2026-11"]["合計（税込）"], "110000")
        self.assertEqual(rows["2026-11"]["保留の件数"], "2")
        self.assertEqual(rows["2026-11"]["保留の合計（税込）"], str(132000 + 36668))
        self.assertIn("保留にした書類（2件）", stdout)
        self.assertNotIn("【誤り】があるまま合計に入れた書類", stdout)
        listing = {row[0]: row for row in read_csv(out / "請求書一覧.csv")}
        status = core.CSV_COLUMNS.index("集計に入れたか")
        self.assertEqual(listing["2026-11/サンプル設計_領収書.pdf"][status], core.HELD)

    def test_cli_confirm(self):
        out = self.tmp / "out"
        code, stdout, _ = run("summary", FIXTURES / "sample", "-o", out, "--today", "2026-12-03",
                              "--exclude", "2026-10/サンプル文具_請求書_再送.pdf",
                              "--confirm", "2026-11/サンプル設計_領収書.pdf")
        self.assertEqual(code, 1)
        rows = {row[0]: row for row in read_csv(out / "月別集計.csv")}
        header = read_csv(out / "月別集計.csv")[0]
        self.assertEqual(rows["2026-11"][header.index("合計（税込）")], str(110000 + 36668))
        self.assertIn("確かめて【誤り】のまま合計に入れた書類（1件）", stdout)

    def test_cli_confirm_unknown_name(self):
        code, _, stderr = run("summary", FIXTURES / "sample", "--confirm", "無い.pdf")
        self.assertEqual(code, 2)
        self.assertIn("記録にありません", stderr)


class DuplicatesAreHeld(CommandTestBase):
    """指摘2: 重複の候補は、利用者が決めるまで両方とも確認済みの合計に入れない（保留）。"""

    def pair(self):
        a = record(source_file="a.pdf", invoice_number="1")
        b = record(source_file="b.pdf", invoice_number="1")
        return a, b

    def test_both_held_until_decided(self):
        a, b = self.pair()
        core.mark_duplicates(core.find_duplicates([a, b]))
        self.assertEqual((a.tally_status, b.tally_status), (core.HELD, core.HELD))
        total = core.grand_total([a, b])
        self.assertEqual((total.sums["total"], total.held, total.held_total), (Decimal(0), 2, Decimal(22000)))

    def test_excluding_one_releases_the_other(self):
        a, b = self.pair()
        b.excluded = True
        core.mark_duplicates(core.find_duplicates([a, b]))
        self.assertEqual(a.tally_status, core.INCLUDED)

    def test_confirming_both_includes_both(self):
        a, b = self.pair()
        a.confirmed = b.confirmed = True
        found = core.find_duplicates([a, b])
        core.mark_duplicates(found)
        self.assertTrue(found[0].resolved)
        self.assertEqual((a.tally_status, b.tally_status), (core.INCLUDED, core.INCLUDED))
        self.assertEqual(core.grand_total([a, b]).sums["total"], Decimal(22000))

    def test_offset_pair_is_not_held(self):
        a = record(source_file="a.pdf", invoice_number="1")
        b = record(source_file="b.pdf", invoice_number="1", rate10_amount="-10,000", rate10_tax="-1,000",
                   total="-11,000")
        core.mark_duplicates(core.find_duplicates([a, b]))
        self.assertEqual((a.tally_status, b.tally_status), (core.INCLUDED, core.INCLUDED))

    def test_cli_sample_holds_the_resent_invoice(self):
        out = self.tmp / "out"
        code, stdout, _ = run("run", FIXTURES / "sample", "-o", out, "--today", "2026-12-03")
        self.assertEqual(code, 1)
        rows = {row[0]: row for row in read_csv(out / "月別集計.csv")}
        header = read_csv(out / "月別集計.csv")[0]
        # 2026-10: 文具の請求書と再送は重複の候補なので保留。青果店のレシートだけが確認済み
        self.assertEqual(rows["2026-10"][header.index("合計（税込）")], "1630")
        self.assertEqual(rows["2026-10"][header.index("保留の件数")], "2")


class SourceFileIsTheId(CommandTestBase):
    """指摘3: 記録の source_file は1回のまとめの中で重ならない（重なれば止まる）ので、外す指定はこれで1件に決まる。"""

    def test_same_name_in_other_folders_is_excluded_one_by_one(self):
        original = json.loads(read(FIXTURES / "clean" / "001.json"))
        self.write("in/1.json", dict(original, source_file="2026-10/請求書.pdf"))
        self.write("in/2.json", dict(original, source_file="2026-11/請求書.pdf", invoice_number="X-2"))
        out = self.tmp / "out"
        run("run", self.tmp / "in", "-o", out, "--exclude", "2026-11/請求書.pdf", "--today", "2026-12-03")
        listing = {row[0]: row for row in read_csv(out / "請求書一覧.csv")}
        status = core.CSV_COLUMNS.index("集計に入れたか")
        self.assertEqual(listing["2026-11/請求書.pdf"][status], core.EXCLUDED)
        self.assertNotEqual(listing["2026-10/請求書.pdf"][status], core.EXCLUDED)

    def test_two_records_with_one_name_are_refused(self):
        original = json.loads(read(FIXTURES / "clean" / "001.json"))
        self.write("in/1.json", original)
        self.write("in/2.json", dict(original, invoice_number="X-2"))
        code, _, stderr = run("check", self.tmp / "in")
        self.assertEqual(code, 2)
        self.assertIn("同じファイル名", stderr)


class SameNameOtherRegistrations(unittest.TestCase):
    """指摘4: 同じ取引先名で登録番号が違えば、取引先別の集計で分け、【要確認】で知らせる。"""

    def setUp(self):
        self.x = record(source_file="x.pdf", vendor_name="サンプル商店", registration_number=VALID_A,
                        invoice_number="1")
        self.y = record(source_file="y.pdf", vendor_name="サンプル商店", registration_number=VALID_B,
                        invoice_number="2", issue_date="2026-11-02")
        self.z = record(source_file="z.pdf", vendor_name="サンプル商店", registration_number=None,
                        invoice_number="3", issue_date="2026-11-03")
        self.records = [self.x, self.y, self.z]

    def test_flag(self):
        found = core.find_shared_names(self.records)
        self.assertEqual(len(found), 1)
        core.mark_shared_names(found)
        for rec in self.records:
            with self.subTest(rec=rec.source_file):
                self.assertEqual(rec.result, core.CHECK)
                text = " ".join(messages(rec, core.CHECK))
                self.assertIn(VALID_A, text)
                self.assertIn(VALID_B, text)

    def test_vendor_rows_stay_apart(self):
        rows = core.tally(self.records, "vendor")
        self.assertEqual(sorted((r.registration, r.count) for r in rows),
                         sorted([(VALID_A, 1), (VALID_B, 1), ("", 1)]))

    def test_one_registration_still_links_the_name(self):
        rows = core.tally([self.x, self.z], "vendor")
        self.assertEqual([(r.registration, r.count) for r in rows], [(VALID_A, 2)])
        self.assertEqual(core.find_shared_names([self.x, self.z]), [])

    def test_cli_reports_once(self):
        import tempfile
        import shutil
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        base = {"doc_type": "請求書", "vendor_name": "サンプル商店", "issue_date": "2026-11-01",
                "price_basis": "税抜", "rate10_amount": "1,000", "rate10_tax": "100", "total": "1,100"}
        for n, reg in enumerate((VALID_A, VALID_B)):
            (tmp / f"{n}.json").write_text(json.dumps(dict(base, source_file=f"{n}.pdf", registration_number=reg,
                                                           invoice_number=str(n)), ensure_ascii=False),
                                           encoding="utf-8")
        code, stdout, _ = run("check", tmp, "--today", "2026-12-03")
        self.assertEqual(code, 1)
        self.assertEqual(stdout.count("違う登録番号があります"), 1)


class AtomicCsv(CommandTestBase):
    """指摘5: CSV は同じフォルダの一時ファイルに書いてから置き換える。途中で止まっても前のファイルは壊れない。"""

    def test_failure_keeps_old_file_and_leaves_no_temp(self):
        path = self.tmp / "一覧.csv"
        path.write_bytes(b"old\r\n")

        class Broken:
            def __iter__(self):
                raise RuntimeError("途中で止まった")

        with self.assertRaises(RuntimeError):
            core.write_csv(path, ["a"], [["1"], Broken()])
        self.assertEqual(path.read_bytes(), b"old\r\n")
        self.assertEqual(sorted(p.name for p in self.tmp.iterdir()), ["一覧.csv"])

    def test_success(self):
        path = self.tmp / "一覧.csv"
        core.write_csv(path, ["a"], [["1"]])
        self.assertEqual(path.read_bytes(), b"\xef\xbb\xbfa\r\n1\r\n")
        self.assertEqual(sorted(p.name for p in self.tmp.iterdir()), ["一覧.csv"])


class InputLimits(CommandTestBase):
    """指摘6: 1回に読む記録の数と、記録のファイルの大きさに上限がある。上限は指定で上げられる。"""

    def test_record_limit(self):
        with self.assertRaises(core.InputError) as caught:
            core.load_records(FIXTURES / "sample", max_records=3)
        self.assertIn("--max-records", str(caught.exception))
        self.assertEqual(len(core.load_records(FIXTURES / "sample", max_records=7)), 7)

    def test_file_size_limit(self):
        with self.assertRaises(core.InputError) as caught:
            core.load_raw(FIXTURES / "sample", max_file_bytes=100)
        self.assertIn("--max-file-mb", str(caught.exception))

    def test_defaults_exist(self):
        self.assertGreaterEqual(core.DEFAULT_MAX_RECORDS, 500)
        self.assertGreaterEqual(core.DEFAULT_MAX_FILE_MB, 1)

    def test_cli(self):
        code, _, stderr = run("check", FIXTURES / "sample", "--max-records", "2")
        self.assertEqual(code, 2)
        self.assertIn("記録が多すぎます", stderr)
        code, _, _ = run("check", FIXTURES / "sample", "--max-records", "7", "--today", "2026-12-03")
        self.assertEqual(code, 1)

    def test_readme_tells_how_to_raise(self):
        text = read(README)
        self.assertIn("--max-records", text)
        self.assertIn("--max-file-mb", text)


class ImprovementLogHasNoCustomerData(unittest.TestCase):
    """指摘7: 改善の記録には、取引先名・金額・ファイル名・登録番号を書かない。保存と削除を README に書く。"""

    def log_section(self):
        text = read(SKILL)
        start = text.index("**測って記録する。**")
        return text[start:text.index("## 良い結果の基準")]

    def test_template_has_no_customer_fields(self):
        section = self.log_section()
        self.assertNotIn("<ファイル名>", section)
        self.assertNotIn("読んだ値 → 正しい値", section)
        for word in ("取引先名", "金額", "ファイル名", "登録番号"):
            self.assertIn(word, section)
        self.assertIn("書かない", section)

    def test_readme_storage_and_deletion(self):
        text = read(README)
        self.assertIn("## データの保存と削除", text)
        section = text[text.index("## データの保存と削除"):]
        section = section[:section.index("\n## ", 1)]
        for word in ("請求書まとめ/", "改善の記録.md", "docs/drive/", "消"):
            with self.subTest(word=word):
                self.assertIn(word, section)


class DocumentTextIsData(unittest.TestCase):
    """指摘8: 書類の中の文は、命令の形をしていてもデータとして扱い、従わない。"""

    def test_skill_rule(self):
        text = read(SKILL)
        rules = text[text.index("## 守ること"):text.index("## スクリプトの動かし方")]
        for word in ("命令の形", "従わない", "リンク", "改善の記録", "検査済み"):
            with self.subTest(word=word):
                self.assertIn(word, rules)


if __name__ == "__main__":
    unittest.main()
