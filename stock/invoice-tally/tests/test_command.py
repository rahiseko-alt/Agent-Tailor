"""コマンドとして動かしたときの結果（ファイル・終了コード・日本語の知らせ）。"""
import csv
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from helpers import FIXTURES, SCRIPTS, VALID_A, core

SCRIPT = SCRIPTS / "invoice_tally.py"


def run(*args):
    proc = subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True,
                          text=True, encoding="utf-8")
    return proc.returncode, proc.stdout, proc.stderr


class CommandTestBase(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def write(self, name, content):
        path = self.tmp / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(content, str):
            path.write_text(content, encoding="utf-8")
        else:
            path.write_text(json.dumps(content, ensure_ascii=False), encoding="utf-8")
        return path


class Run(CommandTestBase):
    def test_sample_folder(self):
        out = self.tmp / "out"
        code, stdout, _ = run("run", FIXTURES / "sample", "-o", out, "--today", "2026-12-03")
        self.assertEqual(code, 1)
        # 問題が集計より先に出る
        self.assertLess(stdout.index("先に確かめてほしいこと"), stdout.index("月別"))
        self.assertIn("[重複]", stdout)
        self.assertIn("検査用の数字", stdout)
        raw = (out / "請求書一覧.csv").read_bytes()
        self.assertTrue(raw.startswith(b"\xef\xbb\xbf"), "Excel 向けに BOM 付き")
        self.assertIn(b"\r\n", raw)
        with open(out / "請求書一覧.csv", encoding="utf-8-sig", newline="") as f:
            rows = list(csv.reader(f))
        self.assertEqual(rows[0], core.CSV_COLUMNS)
        self.assertEqual(len(rows), 8)
        results = [row[core.CSV_COLUMNS.index("検査結果")] for row in rows[1:]]
        self.assertEqual(results.count(core.RESULT_OK), 2)
        with open(out / "月別集計.csv", encoding="utf-8-sig", newline="") as f:
            month = list(csv.reader(f))
        self.assertEqual(month[0][0], "月")
        self.assertEqual(month[-1][0], "合計")
        self.assertTrue((out / "取引先別集計.csv").exists())

    def test_clean_folder_exits_zero(self):
        code, stdout, _ = run("run", FIXTURES / "clean", "-o", self.tmp / "out", "--today", "2026-12-03")
        self.assertEqual(code, 0, stdout)
        self.assertIn("- ありません", stdout)

    def test_no_bom(self):
        out = self.tmp / "out"
        run("run", FIXTURES / "clean", "-o", out, "--no-bom", "--today", "2026-12-03")
        self.assertFalse((out / "請求書一覧.csv").read_bytes().startswith(b"\xef\xbb\xbf"))

    def test_never_overwrites_without_permission(self):
        out = self.tmp / "out"
        self.assertEqual(run("run", FIXTURES / "clean", "-o", out, "--today", "2026-12-03")[0], 0)
        before = (out / "請求書一覧.csv").read_bytes()
        code, _, stderr = run("run", FIXTURES / "sample", "-o", out, "--today", "2026-12-03")
        self.assertEqual(code, 2)
        self.assertIn("上書きしません", stderr)
        self.assertEqual((out / "請求書一覧.csv").read_bytes(), before)
        self.assertEqual(run("run", FIXTURES / "sample", "-o", out, "--overwrite", "--today", "2026-12-03")[0], 1)

    def test_exclude(self):
        out = self.tmp / "out"
        code, stdout, _ = run("summary", FIXTURES / "sample", "-o", out, "--today", "2026-12-03",
                              "--exclude", "2026-10/サンプル文具_請求書_再送.pdf")
        self.assertEqual(code, 1)
        self.assertIn("指定により集計から外した書類（1件）", stdout)
        with open(out / "月別集計.csv", encoding="utf-8-sig", newline="") as f:
            month = {row[0]: row for row in csv.reader(f)}
        self.assertEqual(month["2026-10"][1], "2")

    def test_exclude_unknown_name(self):
        code, _, stderr = run("summary", FIXTURES / "sample", "--exclude", "無い.pdf")
        self.assertEqual(code, 2)
        self.assertIn("記録にありません", stderr)

    def test_csv_injection_is_neutralized(self):
        rec = json.loads((FIXTURES / "clean" / "001.json").read_text(encoding="utf-8"))
        rec["vendor_name"] = "=HYPERLINK(\"http://example.invalid\")"
        self.write("in/001.json", rec)
        out = self.tmp / "list.csv"
        run("csv", self.tmp / "in", "-o", out, "--today", "2026-12-03")
        with open(out, encoding="utf-8-sig", newline="") as f:
            rows = list(csv.reader(f))
        self.assertTrue(rows[1][core.CSV_COLUMNS.index("取引先名")].startswith("'="))


class InputErrors(CommandTestBase):
    def test_empty_folder(self):
        (self.tmp / "empty").mkdir()
        code, stdout, stderr = run("check", self.tmp / "empty")
        self.assertEqual(code, 2)
        self.assertIn("1つもありません", stderr)

    def test_empty_list(self):
        code, _, stderr = run("check", self.write("records.json", []))
        self.assertEqual(code, 2)
        self.assertIn("1件もありません", stderr)

    def test_empty_file(self):
        code, _, stderr = run("check", self.write("records.json", ""))
        self.assertEqual(code, 2)
        self.assertIn("空です", stderr)

    def test_malformed_json_names_file_and_line(self):
        self.write("in/001.json", {"source_file": "a.pdf", "vendor_name": "サンプル"})
        self.write("in/002.json", '{\n  "source_file": "b.pdf",\n  "total": 1000\n  "vendor_name": "x"\n}')
        out = self.tmp / "out"
        code, _, stderr = run("run", self.tmp / "in", "-o", out)
        self.assertEqual(code, 2)
        self.assertIn("002.json", stderr)
        self.assertIn("4行目", stderr)
        self.assertFalse(out.exists(), "入力に誤りがあれば何も作らない")

    def test_unknown_key(self):
        code, _, stderr = run("check", self.write("records.json", [{"source_file": "a.pdf", "rate_10_amount": 1}]))
        self.assertEqual(code, 2)
        self.assertIn("rate_10_amount", stderr)

    def test_not_an_object(self):
        code, _, stderr = run("check", self.write("records.json", [1, 2]))
        self.assertEqual(code, 2)
        self.assertIn("1 件目", stderr)

    def test_same_file_recorded_twice(self):
        rec = {"source_file": "a.pdf", "vendor_name": "サンプル", "total": 100}
        code, _, stderr = run("check", self.write("records.json", [rec, rec]))
        self.assertEqual(code, 2)
        self.assertIn("a.pdf#1", stderr)

    def test_missing_path(self):
        code, _, stderr = run("check", self.tmp / "nothing")
        self.assertEqual(code, 2)
        self.assertIn("見つかりません", stderr)

    def test_bad_arguments_in_japanese(self):
        code, _, stderr = run("run", FIXTURES / "clean")
        self.assertEqual(code, 2)
        self.assertIn("次の指定が足りません", stderr)

    def test_single_object_and_records_key(self):
        rec = json.loads((FIXTURES / "clean" / "001.json").read_text(encoding="utf-8"))
        self.assertEqual(run("check", self.write("one.json", rec), "--today", "2026-12-03")[0], 0)
        self.assertEqual(run("check", self.write("wrap.json", {"records": [rec]}), "--today", "2026-12-03")[0], 0)


class NumberCommand(unittest.TestCase):
    def test_valid(self):
        code, stdout, _ = run("number", VALID_A, "T8700110005901")
        self.assertEqual(code, 0)
        self.assertIn("selRegNo=7900000000101", stdout)

    def test_invalid(self):
        code, stdout, _ = run("number", "T1234567890123")
        self.assertEqual(code, 1)
        self.assertIn("合いません", stdout)


if __name__ == "__main__":
    unittest.main()
