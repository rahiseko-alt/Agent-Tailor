"""render_minutes.py の確認（文字起こしの読み取りから議事録と宿題一覧までを通して確かめる）。"""
import json
import os
import stat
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

    def test_owner_mismatch_in_csv_column(self):
        # 指摘5（レビュー9）: 担当が文字起こしに見当たらない宿題は、CSV のその行の「要確認」の列にも入る
        rows = self.csv.decode("utf-8-sig").strip().split("\r\n")
        takahashi = [r for r in rows if ",高橋," in r]
        self.assertEqual(len(takahashi), 1)
        self.assertIn(",要確認,", takahashi[0])
        self.assertIn("担当「高橋」が文字起こしに見当たりません", takahashi[0])
        self.assertIn("| 4 | =チラシ案を作る | 【要確認】高橋 |", self.md)

    def test_file_permissions_normal(self):
        # レビュー12e: 書き出したファイルは、ふつうのファイルと同じ権限（umask 022 なら 0644）
        umask = os.umask(0)
        os.umask(umask)
        for path in self.dir.glob("2026-12-03_営業定例_*"):
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o666 & ~umask, path.name)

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

    def test_japanese_keys(self):
        # レビュー6: references/minutes-json.md の日本語の項目名でも読む（要確認も）
        _, md = self.render({
            "会議名": "企画会議", "日付": "2026-12-03", "参加者": ["山田", "佐藤"],
            "議題": [{"議題": "新商品", "要点": ["価格を話した"], "決定事項": ["税込3,980円"], "保留事項": ["発売日"]}],
            "宿題": [{"task": "見積書", "owner": "山田", "due": "来週金曜"}],
            "次回予定": {"date": "2026-12-10", "time": "10:00"},
            "要確認": ["社外の参加者の会社名"],
        })
        self.assertIn("| 会議名 | 企画会議 |", md)
        self.assertIn("| 参加者 | 山田、佐藤 |", md)
        self.assertIn("### 1. 新商品", md)
        self.assertIn("- 価格を話した", md)
        self.assertIn("1. 税込3,980円（議題: 新商品）", md)
        self.assertIn("- 発売日（議題: 新商品）", md)
        self.assertIn("2026-12-11（金）（元: 来週金曜）", md)
        self.assertIn("- 日時: 2026-12-10（木） 10:00", md)
        self.assertIn("- 社外の参加者の会社名", md)

    def test_japanese_unclear_kept_with_transcript_findings(self):
        transcript = self.dir / "t.jsonl"
        transcript.write_text(json.dumps({"time": "00:00:01", "speaker": "田中", "text": "はい"}, ensure_ascii=False) + "\n",
                              encoding="utf-8")
        _, md = self.render({"会議名": "定例", "日付": "2026-12-03", "参加者": ["山田"], "要確認": ["金額の桁"]},
                            "--transcript", transcript)
        self.assertIn("- 金額の桁", md)
        self.assertIn("- 文字起こしの話者「田中」が参加者にいません", md)

    def test_owner_without_space_matches_speaker(self):
        # 再レビュー9: 担当「高橋恵」と話者「高橋 恵」は同じ人。要確認にしない
        transcript = self.dir / "t.jsonl"
        transcript.write_text(json.dumps({"time": "00:00:01", "speaker": "高橋 恵", "text": "やります"}, ensure_ascii=False) + "\n",
                              encoding="utf-8")
        _, md = self.render({"title": "定例", "date": "2026-12-03", "participants": ["高橋恵"],
                             "tasks": [{"task": "チラシ", "owner": "高橋恵", "due": "12/5"}]}, "--transcript", transcript)
        self.assertNotIn("見当たりません", md)
        self.assertNotIn("参加者にいません", md)
        self.assertIn("| 1 | チラシ | 高橋恵 |", md)

    def test_tasks_null(self):
        # レビュー12b: "tasks": null は宿題なしとして扱う
        _, md = self.render({"title": "定例", "date": "2026-12-03", "participants": ["山田"], "tasks": None})
        self.assertIn("## 宿題（担当・期限）", md)
        csv_text = next(self.dir.glob("*_宿題一覧.csv")).read_text(encoding="utf-8-sig")
        self.assertEqual(csv_text.strip().split("\r\n"), ["No,宿題,担当,期限,曜日,期限（元の言い方）,要確認,確認すること,議題,出典,備考"])

    def test_participants_by_group(self):
        # レビュー12c: 参加者を社内・社外に分けて渡されたとき
        _, md = self.render({"title": "定例", "date": "2026-12-03",
                             "participants": {"社内": ["山田", "佐藤"], "社外": ["鈴木（A社）"]}})
        self.assertIn("| 参加者 | 社内: 山田、佐藤 / 社外: 鈴木（A社） |", md)

    def test_newlines_do_not_make_headings(self):
        # レビュー12d: 本文の改行で Markdown の見出しや区切りが増えない
        _, md = self.render({"title": "定例\n# 乗っ取り", "date": "2026-12-03", "participants": ["山田"],
                             "agenda": [{"title": "価格\n## 偽の見出し", "points": ["一行目\n## 二行目"]}],
                             "decisions": ["決定A\n## 偽の節\n---"], "pending": ["保留\n# 偽"],
                             "next_meeting": {"date": "2026-12-10", "note": "メモ\n## 偽"}})
        headings = [line for line in md.split("\n") if line.startswith("#")]
        self.assertEqual(headings, ["# 定例 / # 乗っ取り 議事録", "## 議題ごとの要点", "### 1. 価格 / ## 偽の見出し",
                                    "## 決定事項", "## 宿題（担当・期限）", "## 保留事項", "## 次回予定", "## 要確認"])
        self.assertIn("1. 決定A / ## 偽の節 / ---", md)

    def test_not_an_object(self):
        path = self.dir / "list.json"
        path.write_text("[]", encoding="utf-8")
        proc = run("render_minutes.py", path, "--out-dir", self.dir)
        self.assertEqual(proc.returncode, 1)
        self.assertIn("{...} の形", proc.stderr.decode("utf-8"))


    def test_sources_checked_against_transcript(self):
        # 外部レビュー3: 決定事項・宿題の出典（時刻と話者）が文字起こしにあるかを確かめる
        transcript = self.dir / "t.jsonl"
        transcript.write_text(json.dumps({"time": "00:00:10", "end": "00:00:20", "speaker": "山田 太郎", "text": "3,980円で決定"},
                                         ensure_ascii=False) + "\n", encoding="utf-8")
        _, md = self.render({"title": "定例", "date": "2026-12-03", "participants": ["山田 太郎"],
                             "decisions": [{"text": "価格は3,980円", "source": "00:00:15 山田 太郎"},
                                           {"text": "発売は1月", "source": "00:09:00 山田 太郎"},
                                           "広告は出さない"],
                             "tasks": [{"task": "見積書", "owner": "山田 太郎", "due": "12/5", "source": "00:00:10 山田 太郎"}]},
                            "--transcript", transcript)
        self.assertNotIn("決定事項「価格は3,980円」", md)
        self.assertIn("決定事項「発売は1月」: 出典「00:09:00 山田 太郎」が文字起こしに見当たりません", md)
        self.assertIn("決定事項「広告は出さない」: 出典がありません", md)
        self.assertIn("| 1 | 見積書 | 山田 太郎 |", md)

    def test_full_minutes_use_meeting_end_for_last_utterance(self):
        # 外部レビュー（2026-12-04）: 議事録を作る道（render_minutes.py）でも、宿題一覧だけの道（tasks_to_csv.py）と同じく
        # JSON の時刻から分かる会議の終わりを使う。既定の「最後の発言から10分」で決めつけない
        transcript = self.dir / "t.jsonl"
        transcript.write_text(json.dumps({"time": "00:01:00", "speaker": "山田 太郎", "text": "見積もりは私が出します"},
                                         ensure_ascii=False) + "\n", encoding="utf-8")
        data = {"title": "定例", "date": "2026-12-03", "time": "10:00〜11:00", "participants": ["山田 太郎"],
                "decisions": [{"text": "価格は3,980円", "source": "00:30:00 山田 太郎"},
                              {"text": "発売は1月", "source": "01:10:00 山田 太郎"}],
                "tasks": [{"task": "見積書", "owner": "山田 太郎", "due": "12/5", "source": "00:30:00 山田 太郎"}]}
        _, md = self.render(data, "--transcript", transcript)
        # 始まりから30分は、会議の終わり（60分）より前なので通す（10分の既定なら要確認になってしまう）
        self.assertNotIn("出典「00:30:00 山田 太郎」", md)
        self.assertNotIn("10分", md)
        self.assertIn("| 1 | 見積書 | 山田 太郎 |", md)
        # 会議の終わりより後の出典は、会議の終わりを理由に要確認にする
        self.assertIn("決定事項「発売は1月」: 出典「01:10:00 山田 太郎」の時刻が会議の終わり（始まりから60分）より後", md)
        csv_text = next(self.dir.glob("*_宿題一覧.csv")).read_text(encoding="utf-8-sig")
        self.assertNotIn("出典", csv_text.splitlines()[1])

        # 比べるため: 時刻が無ければ既定の10分で見る（同じ出典が要確認になる）
        for f in self.dir.glob("*_議事録.md"):
            f.unlink()
        for f in self.dir.glob("*_宿題一覧.csv"):
            f.unlink()
        data.pop("time")
        _, md = self.render(data, "--transcript", transcript)
        self.assertIn("出典「00:30:00 山田 太郎」の時刻が最後の発言の始まりから10分より後", md)

    def test_owner_same_surname_other_person_flagged(self):
        # 外部レビュー1: 話者「田中 太郎」と担当「田中 花子」は別の人
        transcript = self.dir / "t.jsonl"
        transcript.write_text(json.dumps({"time": "00:00:01", "speaker": "田中 太郎", "text": "やります"}, ensure_ascii=False) + "\n",
                              encoding="utf-8")
        _, md = self.render({"title": "定例", "date": "2026-12-03", "participants": ["田中 太郎"],
                             "tasks": [{"task": "チラシ", "owner": "田中 花子", "due": "12/5", "source": "00:00:01 田中 太郎"}]},
                            "--transcript", transcript)
        self.assertIn("| 1 | チラシ | 【要確認】田中 花子 |", md)
        self.assertIn("名が違います", md)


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
