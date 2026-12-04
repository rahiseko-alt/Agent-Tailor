"""tasks_to_csv.py の確認。"""
import csv
import datetime as dt
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from support import FIXTURES, SCRIPTS  # noqa: E402,F401

import tasks_to_csv as tc  # noqa: E402

BASE = dt.date(2026, 12, 3)


def run_cli(*args, stdin=None):
    return subprocess.run([sys.executable, str(SCRIPTS / "tasks_to_csv.py"), *map(str, args)],
                          input=stdin, capture_output=True)


def read_csv(path):
    raw = Path(path).read_bytes()
    return raw, list(csv.reader(io.StringIO(raw.decode("utf-8-sig"), newline="")))


class OwnerMatchTest(unittest.TestCase):
    def test_whitespace_ignored(self):
        # 再レビュー9: 「高橋恵」と「高橋 恵」・「高橋　恵」（全角の空白）は同じ人
        for speaker in ("高橋 恵", "高橋　恵", "高橋恵"):
            with self.subTest(speaker=speaker):
                self.assertTrue(tc.name_in_transcript("高橋恵", {speaker}, []))
        self.assertTrue(tc.name_in_transcript("高橋 恵", {"高橋恵"}, []))
        self.assertTrue(tc.name_in_transcript("高橋 恵", set(), ["高橋恵さんにお願いします"]))
        self.assertFalse(tc.name_in_transcript("高橋恵", {"山田 太郎"}, ["見積書を作る"]))


    def test_different_given_name_is_not_a_match(self):
        # 外部レビュー1: 姓だけ同じ別の人（田中 太郎 と 田中 花子）を同じ人とみなさない
        for owner in ("田中 花子", "田中花子", "田中　花子"):
            with self.subTest(owner=owner):
                self.assertFalse(tc.name_in_transcript(owner, {"田中 太郎"}, []))
                problem = tc.owner_problem(owner, tc.known_people({"田中 太郎"}), "")
                self.assertIn("名が違います", problem)
        self.assertTrue(tc.name_in_transcript("田中花子", {"田中 太郎", "田中 花子"}, []))

    def test_full_name_with_surname_only_speaker_needs_check(self):
        # 話者が「高橋さん」だけなら、名（恵）は確かめられないので要確認
        problem = tc.owner_problem("高橋恵", tc.known_people({"高橋さん"}), "")
        self.assertIn("名を確かめられません", problem)

    def test_surname_only_owner(self):
        people = tc.known_people({"田中 太郎", "山田 花子"})
        self.assertIsNone(tc.owner_problem("田中", people, ""))
        two = tc.known_people({"田中 太郎", "田中 花子"})
        problem = tc.owner_problem("田中", two, "")
        self.assertIn("同じ姓の人が複数います", problem)
        self.assertIn("田中 太郎", problem)
        self.assertIn("田中 花子", problem)

    def test_participants_count_as_known(self):
        self.assertTrue(tc.name_in_transcript("佐藤 一郎", {"山田 太郎"}, [], participants=["佐藤 一郎"]))
        self.assertEqual(tc.names_from({"社内": ["佐藤 一郎", "山田"], "社外": "鈴木、高橋 恵"}),
                         ["佐藤 一郎", "山田", "鈴木", "高橋 恵"])

    def test_participants_split_on_middle_dot(self):
        # レビュー4: 「田中・佐藤」は2人。カタカナの「ジョン・スミス」は1人のまま
        self.assertEqual(tc.names_from("田中・佐藤"), ["田中", "佐藤"])
        self.assertEqual(tc.names_from("田中さん・佐藤 花子、山田"), ["田中さん", "佐藤 花子", "山田"])
        self.assertEqual(tc.names_from("ジョン・スミス"), ["ジョン・スミス"])
        self.assertEqual(tc.names_from(["ジョン・スミス", "佐々木・林"]), ["ジョン・スミス", "佐々木", "林"])

    def test_surname_only_owner_with_other_full_name_in_body(self):
        # レビュー3: 話者は「田中 太郎」だけでも、本文に「田中花子さん」がいれば田中は2人
        people = tc.known_people({"田中 太郎", "山田 花子"})
        problem = tc.owner_problem("田中", people, tc._body_text(["資料は田中花子さんが持っています"]))
        self.assertIn("同じ姓の人が複数います", problem)
        self.assertIn("田中 花子", problem)
        # 本文の名が話者と同じ人なら1人のまま
        self.assertIsNone(tc.owner_problem("田中", people, tc._body_text(["田中太郎さんにお願いします"])))
        # 「田中さん」「田中部長さん」は別の人として数えない
        self.assertIsNone(tc.owner_problem("田中", people, tc._body_text(["田中さんと田中部長さん"])))

    def test_titles_and_honorifics_are_not_given_names(self):
        # 「田中先輩さん」「田中代理さん」などの肩書き・呼び方を、別の人の名として数えない
        people = tc.known_people({"田中 太郎", "山田 花子"})
        for title in ["先輩", "後輩", "代理", "補佐", "取締役", "殿", "社長", "会長", "専務", "常務",
                      "主任", "係長", "室長", "所長", "店長", "先生", "君"]:
            with self.subTest(title=title):
                self.assertIsNone(tc.owner_problem("田中", people, tc._body_text([f"田中{title}さんにお願いします"])))
        self.assertIsNone(tc.owner_problem("田中", people, tc._body_text(["田中部長代理さんと田中課長代理さん"])))
        # 本物の別の名は、これまでどおり数える
        self.assertIn("同じ姓の人が複数います",
                      tc.owner_problem("田中", people, tc._body_text(["田中先輩さんと田中花子さん"])))


class SafeCellTest(unittest.TestCase):
    def test_full_width_and_leading_space_starters(self):
        # 外部レビュー2: 全角の ＝＋－＠、先頭の空白のあとの = + - @、先頭のタブ・改行も式として動かさない
        for value in ("＝1+1", "＋1", "－1", "＠SUM(A1)", " =1+1", "　=1+1", "  ＠x", "\t=1", "\r=1", "\n=1",
                      "\tabc", "=1", "+1", "-1", "@a"):
            with self.subTest(value=value):
                self.assertTrue(tc._safe_cell(value).startswith("'"), tc._safe_cell(value))
        for value in ("山田", "1-2", "a=b", "", "  山田", "ーー"):
            with self.subTest(value=value):
                self.assertFalse(tc._safe_cell(value).startswith("'"))

    def test_numbers_are_not_quoted(self):
        self.assertEqual(tc._safe_cell(3), "3")


class SourceCheckTest(unittest.TestCase):
    UTTERANCES = [{"time": "00:00:03", "end": "00:00:12", "speaker": "山田 太郎", "text": "始めます"},
                  {"time": "00:00:26", "end": "00:00:40", "speaker": "鈴木 一郎", "text": "明日連絡します"}]

    def test_source_exists(self):
        self.assertIsNone(tc.source_problem("00:00:03 山田 太郎", self.UTTERANCES))
        self.assertIsNone(tc.source_problem("00:00:34 鈴木 一郎", self.UTTERANCES))  # まとめた発言の途中
        self.assertIsNone(tc.source_problem("0:26 鈴木", self.UTTERANCES))

    def test_source_missing_or_wrong(self):
        self.assertIn("出典がありません", tc.source_problem("", self.UTTERANCES))
        self.assertIn("見当たりません", tc.source_problem("00:05:00 山田 太郎", self.UTTERANCES))
        self.assertIn("見当たりません", tc.source_problem("00:00:03 鈴木 一郎", self.UTTERANCES))

    def test_source_without_time_checks_speaker(self):
        self.assertIsNone(tc.source_problem("山田 太郎", self.UTTERANCES))
        self.assertIn("見当たりません", tc.source_problem("佐藤 花子", self.UTTERANCES))

    def test_source_without_end_uses_next_start(self):
        # レビュー1: 終わりの時刻が無い文字起こしでは、次の発言の始まりまでをその発言とみなす
        utterances = [{"time": "00:12:30", "speaker": "山田 太郎", "text": "見積もりは私が"},
                      {"time": "00:13:10", "speaker": "鈴木 一郎", "text": "了解です"}]
        self.assertIsNone(tc.source_problem("00:12:45 山田 太郎", utterances))
        self.assertIn("見当たりません", tc.source_problem("00:12:45 鈴木 一郎", utterances))
        self.assertIn("見当たりません", tc.source_problem("00:12:00 山田 太郎", utterances))
        # 最後の発言は、始まりから10分以内まで
        self.assertIsNone(tc.source_problem("00:20:00 鈴木", utterances))
        self.assertIsNone(tc.source_problem("00:23:10 鈴木", utterances))

    def test_last_utterance_without_end_is_limited(self):
        # 外部レビュー3: 終わりの無い最後の発言は、始まりから10分を過ぎた時刻を通さない
        utterances = [{"time": "00:12:30", "speaker": "山田 太郎", "text": "見積もりは私が"},
                      {"time": "00:13:10", "speaker": "鈴木 一郎", "text": "了解です"}]
        problem = tc.source_problem("00:23:11 鈴木", utterances)
        self.assertIsNotNone(problem)
        self.assertIn("10分", problem)
        self.assertIsNotNone(tc.source_problem("05:00:00 鈴木", utterances))
        # 会議の長さが分かれば、その終わりまで通す
        self.assertIsNone(tc.source_problem("00:40:00 鈴木", utterances, meeting_end=45 * 60))
        self.assertIsNotNone(tc.source_problem("00:50:00 鈴木", utterances, meeting_end=45 * 60))
        # 分数は変えられる
        self.assertIsNone(tc.source_problem("00:30:00 鈴木", utterances, tail_minutes=20))

    def test_meeting_length_from_minutes(self):
        self.assertEqual(tc.meeting_length_seconds({"time": "10:00〜10:30"}), 30 * 60)
        self.assertEqual(tc.meeting_length_seconds({"時刻": "13:00-14:15"}), 75 * 60)
        self.assertIsNone(tc.meeting_length_seconds({"time": "10:00"}))
        self.assertIsNone(tc.meeting_length_seconds({}))
        self.assertIsNone(tc.meeting_length_seconds({"time": "10:30〜10:00"}))

    def test_source_speaker_must_be_full_name_or_surname(self):
        # レビュー2: 「山」の1文字は「山田 太郎」と一致させない
        self.assertIn("見当たりません", tc.source_problem("00:00:03 山", self.UTTERANCES))
        self.assertIn("見当たりません", tc.source_problem("山", self.UTTERANCES))
        self.assertIn("見当たりません", tc.source_problem("00:00:03 山田 太", self.UTTERANCES))
        self.assertIsNone(tc.source_problem("00:00:03 山田さん", self.UTTERANCES))
        self.assertIsNone(tc.source_problem("00:00:03 山田太郎", self.UTTERANCES))
        # 話者が姓だけで書かれた文字起こしでも、出典の姓名は通す
        only_surname = [{"time": "00:00:03", "speaker": "山田さん", "text": "始めます"}]
        self.assertIsNone(tc.source_problem("00:00:03 山田 太郎", only_surname))


class BuildRowsTest(unittest.TestCase):
    def test_english_and_japanese_keys(self):
        rows = tc.build_rows([
            {"task": "見積書を作る", "owner": "山田", "due": "来週金曜"},
            {"内容": "チラシ案", "担当": "佐藤", "期限": "12/8", "議題": "販促"},
            "取引先に電話する",
        ], BASE)
        self.assertEqual([r["task"] for r in rows], ["見積書を作る", "チラシ案", "取引先に電話する"])
        self.assertEqual([r["due"]["date"] for r in rows], ["2026-12-11", "2026-12-08", None])
        self.assertEqual(rows[1]["topic"], "販促")
        self.assertEqual(rows[0]["checks"], [])
        self.assertIn("担当が決まっていません", rows[2]["checks"])

    def test_unsure_owner(self):
        for owner in ("", "【要確認】", "未定", "？"):
            rows = tc.build_rows([{"task": "x", "owner": owner, "due": "明日"}], BASE)
            self.assertIn("担当が決まっていません", rows[0]["checks"], owner)

    def test_owner_list(self):
        rows = tc.build_rows([{"task": "x", "owner": ["山田", "佐藤"], "due": "明日"}], BASE)
        self.assertEqual(rows[0]["owner"], "山田、佐藤")


class CsvFormatTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def write_json(self, data, name="tasks.json"):
        path = self.dir / name
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return path

    def test_bom_crlf_and_columns(self):
        out = self.dir / "宿題一覧.csv"
        proc = run_cli(FIXTURES / "minutes.json", "-o", out)
        self.assertEqual(proc.returncode, 0, proc.stderr.decode("utf-8"))
        raw, rows = read_csv(out)
        self.assertTrue(raw.startswith(b"\xef\xbb\xbf"))  # Excel 用の BOM
        self.assertIn(b"\r\n", raw)
        self.assertEqual(rows[0], tc.COLUMNS)
        self.assertEqual(len(rows), 5)
        # 議事録の JSON の date を会議の日として使う
        self.assertEqual(rows[1][3:6], ["2026-12-11", "金", "来週金曜"])
        self.assertIn("宿題 4件", proc.stderr.decode("utf-8"))

    def test_formula_injection_guard(self):
        path = self.write_json([{"task": "=HYPERLINK(\"http://example.com\")", "owner": "+山田", "due": "明日"},
                                {"task": "@SUM(A1)", "owner": "-佐藤", "due": "明日"}])
        out = self.dir / "a.csv"
        self.assertEqual(run_cli(path, "-o", out, "--base-date", "2026-12-03").returncode, 0)
        _, rows = read_csv(out)
        self.assertEqual(rows[1][1], "'=HYPERLINK(\"http://example.com\")")
        self.assertEqual(rows[1][2], "'+山田")
        self.assertEqual(rows[2][1], "'@SUM(A1)")
        self.assertEqual(rows[2][2], "'-佐藤")

    def test_no_data_loss_with_commas_quotes_newlines(self):
        task = '見積書（A案, B案）を "急ぎで"\n作る'
        path = self.write_json({"tasks": [{"task": task, "owner": "山田", "due": "12月5日 17時", "note": "備考,あり"}]})
        out = self.dir / "b.csv"
        self.assertEqual(run_cli(path, "-o", out, "--base-date", "2026-12-03").returncode, 0)
        _, rows = read_csv(out)
        self.assertEqual(rows[1][1], task)
        self.assertEqual(rows[1][3], "2026-12-05 17:00")
        self.assertEqual(rows[1][10], "備考,あり")

    def test_needs_check_columns(self):
        path = self.write_json([{"task": "発売日を決める", "owner": "", "due": "来週中"}])
        out = self.dir / "c.csv"
        run_cli(path, "-o", out, "--base-date", "2026-12-03")
        _, rows = read_csv(out)
        self.assertEqual(rows[1][6], "要確認")
        self.assertIn("担当が決まっていません", rows[1][7])
        self.assertIn("推定", rows[1][7])

    def test_without_base_date_warns(self):
        path = self.write_json([{"task": "x", "owner": "山田", "due": "来週金曜"}])
        out = self.dir / "d.csv"
        proc = run_cli(path, "-o", out)
        self.assertEqual(proc.returncode, 0)
        self.assertIn("会議の日が分からない", proc.stderr.decode("utf-8"))
        _, rows = read_csv(out)
        self.assertEqual(rows[1][3], "")
        self.assertEqual(rows[1][5], "来週金曜")

    def test_refuses_overwrite(self):
        out = self.dir / "e.csv"
        out.write_text("残したい中身", encoding="utf-8")
        proc = run_cli(FIXTURES / "minutes.json", "-o", out)
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(out.read_text(encoding="utf-8"), "残したい中身")
        self.assertEqual(run_cli(FIXTURES / "minutes.json", "-o", out, "--overwrite").returncode, 0)

    def test_bad_inputs(self):
        cases = {"broken.json": "{\"tasks\": [", "empty.json": "", "wrong.json": "{\"title\": \"x\"}", "number.json": "3"}
        for name, content in cases.items():
            path = self.dir / name
            path.write_text(content, encoding="utf-8")
            proc = run_cli(path, "-o", self.dir / f"{name}.csv")
            self.assertEqual(proc.returncode, 1, name)
            self.assertIn("エラー:", proc.stderr.decode("utf-8"))
            self.assertFalse((self.dir / f"{name}.csv").exists())

    def test_tasks_null_is_empty(self):
        # レビュー12b: "tasks": null は宿題なし（止まらずに見出しだけの CSV）
        for data in ({"date": "2026-12-03", "tasks": None}, {"date": "2026-12-03", "宿題": None}):
            path = self.dir / "null.json"
            path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            out = self.dir / "null.csv"
            proc = run_cli(path, "-o", out, "--overwrite")
            self.assertEqual(proc.returncode, 0, proc.stderr.decode("utf-8"))
            self.assertEqual(len(read_csv(out)[1]), 1)
        self.assertEqual(tc.extract_tasks({"tasks": None}), [])

    def write_transcript(self, *lines):
        path = self.dir / "読み取り.jsonl"
        path.write_text("".join(json.dumps(x, ensure_ascii=False) + "\n" for x in lines), encoding="utf-8")
        return path

    def test_transcript_option_checks_owners(self):
        # 再レビュー10: 宿題だけの流れでも、担当が文字起こしにいるかを確かめる
        transcript = self.write_transcript({"time": "00:00:01", "speaker": "山田 太郎", "text": "見積書は私が作ります"},
                                           {"time": "00:00:05", "speaker": "高橋 恵", "text": "チラシは私が"})
        tasks = self.dir / "宿題.json"
        tasks.write_text(json.dumps({"date": "2026-12-03", "tasks": [
            {"task": "見積書", "owner": "山田さん", "due": "12/5", "source": "00:00:01 山田 太郎"},
            {"task": "チラシ", "owner": "高橋恵", "due": "12/5", "source": "00:00:05 高橋 恵"},
            {"task": "連絡", "owner": "田中", "due": "12/5", "source": "00:00:05"},
        ]}, ensure_ascii=False), encoding="utf-8")
        out = self.dir / "宿題一覧.csv"
        proc = run_cli(tasks, "-o", out, "--transcript", transcript)
        self.assertEqual(proc.returncode, 0, proc.stderr.decode("utf-8"))
        rows = read_csv(out)[1]
        self.assertEqual([r[6] for r in rows[1:]], ["", "", "要確認"])
        self.assertIn("担当「田中」が文字起こしに見当たりません", rows[3][7])
        self.assertIn("要確認: 宿題3「連絡」", proc.stderr.decode("utf-8"))

    def test_transcript_not_jsonl(self):
        bad = self.dir / "bad.jsonl"
        bad.write_text("WEBVTT\n", encoding="utf-8")
        proc = run_cli(FIXTURES / "minutes.json", "-o", self.dir / "x.csv", "--transcript", bad)
        self.assertEqual(proc.returncode, 1)
        self.assertIn("JSON Lines ではありません", proc.stderr.decode("utf-8"))

    def test_stdin_to_stdout(self):
        proc = run_cli("-", "-o", "-", "--base-date", "2026-12-03",
                       stdin=json.dumps([{"task": "a", "owner": "b", "due": "明日"}]).encode("utf-8"))
        self.assertEqual(proc.returncode, 0)
        text = proc.stdout.decode("utf-8")
        self.assertTrue(text.startswith("No,宿題"))
        self.assertIn("2026-12-04", text)

    def test_output_option_required(self):
        proc = run_cli(FIXTURES / "minutes.json")
        self.assertEqual(proc.returncode, 2)
        self.assertIn("次の指定が足りません", proc.stderr.decode("utf-8"))


if __name__ == "__main__":
    unittest.main()
