"""render_minutes.py の確認（文字起こしの読み取りから議事録と宿題一覧までを通して確かめる）。"""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from support import FIXTURES, SCRIPTS  # noqa: E402,F401

import render_minutes as rm  # noqa: E402


def run(script, *args):
    return subprocess.run([sys.executable, str(SCRIPTS / script), *map(str, args)], capture_output=True)


class EndToEndTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.parsed = self.dir / "読み取り.jsonl"
        self.assertEqual(run("parse_transcript.py", FIXTURES / "teams.vtt", "-o", self.parsed).returncode, 0)
        self.proc = run("render_minutes.py", FIXTURES / "minutes.json", "--out-dir", self.dir, "--transcript", self.parsed)
        self.stdout = self.proc.stdout.decode("utf-8")
        self.md = (self.dir / "2026-12-03_営業定例_議事録.md").read_text(encoding="utf-8")
        self.csv = (self.dir / "2026-12-03_営業定例_宿題一覧.csv").read_bytes()

    def tearDown(self):
        self.tmp.cleanup()

    def test_exit_and_report(self):
        self.assertEqual(self.proc.returncode, 0, self.proc.stderr.decode("utf-8"))
        self.assertIn("宿題 4件（要確認 2件）", self.stdout)

    def test_sections_in_order(self):
        headings = ["| 会議名 | 営業定例 |", "| 日時 | 2026-12-03（木） 10:00〜10:30 |", "| 参加者 | 山田 太郎、佐藤 花子、鈴木 一郎 |",
                    "## 議題ごとの要点", "## 決定事項", "## 宿題（担当・期限）", "## 保留事項", "## 次回予定", "## 要確認"]
        positions = [self.md.index(h) for h in headings]
        self.assertEqual(positions, sorted(positions))

    def test_decisions_and_pending_keep_topic(self):
        self.assertIn("1. 新商品の価格は税込3,980円とする（議題: 新商品の価格・00:00:21 山田 太郎）", self.md)
        self.assertIn("- 発売日（議題: 新商品の価格）", self.md)

    def test_deadline_shows_date_and_original(self):
        self.assertIn("| 1 | 見積書を作る | 山田 太郎 | 2026-12-11（金）（元: 来週金曜） |", self.md)
        self.assertIn("【要確認】2026-12-04（金）（元: 今週中。", self.md)

    def test_missing_owner_and_deadline_marked(self):
        self.assertIn("| 3 | 発売日の候補を出す | 【要確認】 | 【要確認】期限なし", self.md)

    def test_owner_not_in_transcript(self):
        self.assertIn("担当「高橋」が文字起こしに見当たりません", self.md)

    def test_next_meeting(self):
        self.assertIn("- 日時: 2026-12-10（木） 10:00", self.md)

    def test_csv_matches_markdown(self):
        self.assertTrue(self.csv.startswith(b"\xef\xbb\xbf"))
        text = self.csv.decode("utf-8-sig")
        self.assertEqual(len(text.strip().split("\r\n")), 5)
        self.assertIn("見積書を作る,山田 太郎,2026-12-11,金,来週金曜", text)

    def test_refuses_overwrite_without_partial_write(self):
        md = self.dir / "2026-12-03_営業定例_議事録.md"
        md.write_text("手で直した議事録", encoding="utf-8")
        (self.dir / "2026-12-03_営業定例_宿題一覧.csv").unlink()
        proc = run("render_minutes.py", FIXTURES / "minutes.json", "--out-dir", self.dir)
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(md.read_text(encoding="utf-8"), "手で直した議事録")
        self.assertFalse((self.dir / "2026-12-03_営業定例_宿題一覧.csv").exists())


class UnknownsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def render(self, data, *extra):
        path = self.dir / "in.json"
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        proc = run("render_minutes.py", path, "--out-dir", self.dir, *extra)
        self.assertEqual(proc.returncode, 0, proc.stderr.decode("utf-8"))
        md_files = list(self.dir.glob("*_議事録.md"))
        self.assertEqual(len(md_files), 1)
        return md_files[0].name, md_files[0].read_text(encoding="utf-8")

    def test_everything_missing(self):
        name, md = self.render({"tasks": [{"task": "見積書", "owner": "山田", "due": "来週金曜"}]})
        self.assertEqual(name, "日付不明_会議_議事録.md")
        self.assertIn("| 会議名 | 【要確認】 |", md)
        self.assertIn("| 日時 | 【要確認】 |", md)
        self.assertIn("| 参加者 | 【要確認】 |", md)
        self.assertIn("会議の日付が分かりません", md)
        self.assertIn("【要確認】来週金曜（会議の日付が分からないため", md)
        self.assertIn("- 決まっていません", md)
        self.assertIn("- なし（決まったことは読み取れませんでした）", md)

    def test_japanese_date_and_base_override(self):
        _, md = self.render({"title": "定例", "date": "2026年12月3日", "participants": "山田",
                             "tasks": [{"task": "x", "owner": "山田", "due": "明日"}]})
        self.assertIn("2026-12-04（金）（元: 明日）", md)

    def test_table_cells_escaped(self):
        _, md = self.render({"title": "定例", "date": "2026-12-03", "participants": ["山田"],
                             "tasks": [{"task": "A|B\n案", "owner": "山田", "due": "12/5"}]})
        self.assertIn("| 1 | A\\|B / 案 | 山田 |", md)

    def test_name_option_and_safe_filename(self):
        name, _ = self.render({"title": "営業/定例:第3回?", "date": "2026-12-03"})
        self.assertEqual(name, "2026-12-03_営業定例第3回_議事録.md")

    def test_unclear_items_listed(self):
        _, md = self.render({"title": "定例", "date": "2026-12-03", "participants": ["山田"],
                             "unclear": ["00:12:10 の発言者が聞き取れません"]})
        self.assertIn("- 00:12:10 の発言者が聞き取れません", md)

    def test_not_an_object(self):
        path = self.dir / "list.json"
        path.write_text("[]", encoding="utf-8")
        proc = run("render_minutes.py", path, "--out-dir", self.dir)
        self.assertEqual(proc.returncode, 1)
        self.assertIn("{...} の形", proc.stderr.decode("utf-8"))


class HelpersTest(unittest.TestCase):
    def test_safe_filename(self):
        self.assertEqual(rm.safe_filename('a<b>c:"d"/e\\f|g?h*'), "abcdefgh")
        self.assertEqual(rm.safe_filename("   "), "議事録")
        self.assertEqual(len(rm.safe_filename("あ" * 100)), 60)

    def test_bare_name(self):
        self.assertEqual(rm._bare("山田さん"), "山田")
        self.assertEqual(rm._bare("佐藤 花子（営業部）"), "佐藤 花子")


if __name__ == "__main__":
    unittest.main()
