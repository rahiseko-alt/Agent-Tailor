"""parse_transcript.py の確認（python3 -m unittest discover -s tests -v）。"""
import io
import json
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

from support import FIXTURES, SCRIPTS  # noqa: E402,F401

import parse_transcript as pt  # noqa: E402


def parse_file(name, **kwargs):
    path = FIXTURES / name
    return pt.parse(path.read_bytes(), str(path), **kwargs)


def run_cli(*args, stdin=None):
    return subprocess.run([sys.executable, str(SCRIPTS / "parse_transcript.py"), *map(str, args)],
                          input=stdin, capture_output=True)


def make_docx(paragraphs):
    ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    body = "".join(f'<w:p><w:r><w:t xml:space="preserve">{p}</w:t></w:r></w:p>' for p in paragraphs)
    xml = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="{ns}"><w:body>{body}</w:body></w:document>'
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", xml)
    return buf.getvalue()


class TimestampTest(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(pt.parse_timestamp("00:01:02.500"), 62.5)
        self.assertEqual(pt.parse_timestamp("00:01:02,5"), 62.5)
        self.assertEqual(pt.parse_timestamp("1:02"), 62)
        self.assertEqual(pt.parse_timestamp("01:00:00"), 3600)
        self.assertEqual(pt.parse_timestamp("00:02:60.000"), 180)  # 書き出しの丸めの「60秒」はくり上げる

    def test_broken(self):
        for value in ("00:61:00", "00:00:75", "ab", "", "0X:00:01"):
            self.assertIsNone(pt.parse_timestamp(value), value)

    def test_format(self):
        self.assertEqual(pt.format_seconds(3723.9), "01:02:03")
        self.assertIsNone(pt.format_seconds(None))


class TeamsVttTest(unittest.TestCase):
    def setUp(self):
        self.result = parse_file("teams.vtt")
        self.u = self.result.utterances

    def test_format_and_speakers(self):
        self.assertEqual(self.result.fmt, "vtt")
        self.assertEqual([x.speaker for x in self.u], ["山田 太郎", "佐藤 花子", "山田 太郎", "鈴木 一郎"])

    def test_same_speaker_merged(self):
        self.assertEqual(self.u[0].text, "それでは営業定例を始めます。最初の議題は、新商品の価格です。")
        self.assertEqual((self.u[0].time, self.u[0].end), ("00:00:03", "00:00:12"))

    def test_multiline_cue_joined(self):
        self.assertEqual(self.u[1].text, "試算では、税込3,980円なら利益が出ます。")

    def test_two_voices_in_one_cue(self):
        self.assertTrue(self.u[2].text.endswith("見積書は私が来週金曜までに作ります。"))
        self.assertTrue(self.u[3].text.startswith("了解です。"))

    def test_tags_notes_settings_removed(self):
        joined = "\n".join(x.text for x in self.u)
        for junk in ("<", ">", "align:", "NOTE", "::cue", "WEBVTT", "3f2a9c1e", "&amp;", "&nbsp;"):
            self.assertNotIn(junk, joined)
        self.assertIn("明日中に私がします。& 発売日は 保留で。", joined)

    def test_no_warnings(self):
        self.assertEqual(self.result.warnings, [])


class EncodingTest(unittest.TestCase):
    def setUp(self):
        self.text = (FIXTURES / "zoom.vtt").read_text(encoding="utf-8")
        self.expected = [(u.speaker, u.text) for u in parse_file("zoom.vtt").utterances]

    def check(self, data, label_part):
        result = pt.parse(data, "x.vtt")
        self.assertEqual([(u.speaker, u.text) for u in result.utterances], self.expected)
        self.assertIn(label_part, result.encoding)

    def test_bom_and_crlf(self):
        self.check(("\ufeff" + self.text.replace("\n", "\r\n")).encode("utf-8"), "BOM")

    def test_shift_jis(self):
        self.check(self.text.encode("cp932"), "Shift_JIS")

    def test_utf16(self):
        self.check(self.text.encode("utf-16"), "UTF-16")

    def test_euc_jp(self):
        self.check(self.text.encode("euc_jp"), "EUC-JP")

    def test_old_mac_cr(self):
        self.check(self.text.replace("\n", "\r").encode("utf-8"), "UTF-8")


class CaptionEdgeTest(unittest.TestCase):
    def parse_text(self, text, name="x.vtt"):
        return pt.parse(text.encode("utf-8"), name)

    def test_header_without_blank_line(self):
        r = self.parse_text("WEBVTT\n00:00:01.000 --> 00:00:02.000\n山田: 最初の字幕\n")
        self.assertEqual([(u.time, u.speaker, u.text) for u in r.utterances], [("00:00:01", "山田", "最初の字幕")])

    def test_text_before_timing_is_not_dropped(self):
        r = self.parse_text("1\n00:00:01,000 --> 00:00:02,000\nA です\n\n取り残された 本文\n00:00:03,000 --> 00:00:04,000\nB です\n", "x.srt")
        self.assertEqual([u.text for u in r.utterances], ["A です", "取り残された 本文", "B です"])
        self.assertTrue(r.warnings)

    def test_voice_without_closing_tag_over_lines(self):
        r = self.parse_text("WEBVTT\n\n00:00:01.000 --> 00:00:05.000\n<v 山田>一行目\n二行目\n")
        self.assertEqual([(u.speaker, u.text) for u in r.utterances], [("山田", "一行目二行目")])

    def test_ruby_and_timestamp_tags(self):
        r = self.parse_text("WEBVTT\n\n00:00:01.000 --> 00:00:05.000\n<ruby>議事録<rt>ぎじろく</rt></ruby>を<00:00:02.000>作る\n")
        self.assertEqual(r.utterances[0].text, "議事録を作る")


class ReviewRegressionTest(unittest.TestCase):
    """2026-12-03 のレビューで見つかった不具合の再発を防ぐ。"""

    def test_memo_with_arrow_is_plain_text(self):
        text = "作業メモ\n手順を 3 --> 5 の順に入れ替える\n山田: 確認します\n"
        r = pt.parse(text.encode("utf-8"), "memo.txt")
        self.assertEqual(r.fmt, "txt")
        self.assertEqual([u.text for u in r.utterances], ["作業メモ", "手順を 3 --> 5 の順に入れ替える", "確認します"])
        self.assertEqual(r.warnings, [])

    def test_real_timing_line_in_txt_is_subtitle(self):
        r = pt.parse("1\n00:00:01,000 --> 00:00:02,000\n山田: はい\n".encode("utf-8"), "a.txt")
        self.assertEqual(r.fmt, "srt")

    def test_arrow_line_inside_subtitle_kept(self):
        r = pt.parse("WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n山田: 順番は\n3 --> 5 です\n".encode("utf-8"), "a.vtt")
        self.assertEqual([u.text for u in r.utterances], ["順番は3 --> 5 です"])
        self.assertTrue(any("そのまま本文として残しました" in w for w in r.warnings))

    def test_merge_splits_after_60_seconds(self):
        cues = "".join(f"00:00:{a:02d}.000 --> 00:{b // 60:02d}:{b % 60:02d}.000\n<v 山田>発言{a}</v>\n\n"
                       for a, b in ((0, 30), (30, 50), (50, 70)))
        u = pt.parse(("WEBVTT\n\n" + cues).encode("utf-8"), "a.vtt").utterances
        self.assertEqual([(x.time, x.end, x.text) for x in u],
                         [("00:00:00", "00:00:50", "発言0発言30"), ("00:00:50", "00:01:10", "発言50")])

    def test_merge_splits_after_400_characters(self):
        line = "あ" * 150
        u = pt.parse(("山田: " + line + "\n" + line + "\n" + line + "\n").encode("utf-8"), "a.txt").utterances
        self.assertEqual([(x.speaker, len(x.text)) for x in u], [("山田", 300), ("山田", 150)])

    def test_long_memo_is_fast_and_keeps_everything(self):
        import time
        text = "山田: 始め\n" + "続きの行です\n" * 100000
        started = time.time()
        u = pt.parse(text.encode("utf-8"), "a.txt").utterances
        self.assertLess(time.time() - started, 10)
        self.assertEqual(sum(len(x.text) for x in u), len("始め") + len("続きの行です") * 100000)
        self.assertTrue(all(x.speaker == "山田" for x in u))

    def test_halfwidth_kana_shift_jis(self):
        text = "ｶｲｷﾞﾉﾒﾓ ﾐﾂﾓﾘｼｮ ｦ ﾂｸﾙ\n"
        r = pt.parse(text.encode("cp932"), "a.txt")
        self.assertIn("Shift_JIS", r.encoding)
        self.assertEqual(r.utterances[0].text, text.strip())

    def test_utf16_without_bom(self):
        r = pt.parse("山田: はい\n".encode("utf-16-le"), "a.txt")
        self.assertEqual((r.utterances[0].speaker, r.utterances[0].text), ("山田", "はい"))


class ArrowInMemoTest(unittest.TestCase):
    """再レビュー1: メモの中の「時刻 -> 時刻」で、ファイル全体を字幕とみなしたり、後ろの文を捨てたりしない。"""

    def parse(self, text, name="memo.txt"):
        return pt.parse(text.encode("utf-8"), name)

    def test_time_change_lines_stay_text(self):
        for line in ("開始は 10:00 -> 10:30 に変更", "9:30 --> 10:00 で開始に決定", "10:00 --> 10:30",
                     "00:00:01.000 --> 00:00:02.000 で開始に決定", "00:01.000 --> 00:02.000 の区間を切り出す"):
            with self.subTest(line=line):
                r = self.parse(f"打ち合わせメモ\n{line}\n山田: 了解です\n")
                self.assertEqual(r.fmt, "txt")
                self.assertEqual([u.text for u in r.utterances], ["打ち合わせメモ", line, "了解です"])

    def test_time_dash_speaker(self):
        # 3回目の見直し3: 「00:00:05 - 山田: はじめます」は時刻と話者を読む（- – — のどれでも）
        r = self.parse("00:00:05 - 山田: はじめます\n00:00:09 – 佐藤：了解です\n[00:00:12] — 鈴木: はい\n")
        self.assertEqual([(u.time, u.speaker, u.text) for u in r.utterances],
                         [("00:00:05", "山田", "はじめます"), ("00:00:09", "佐藤", "了解です"), ("00:00:12", "鈴木", "はい")])

    def test_time_range_line_kept_whole(self):
        for line in ("10:00:00 〜 10:30:00 会議", "10:00:00 - 10:30:00 会議", "00:00:01.000 --> 00:00:02.000 で開始"):
            with self.subTest(line=line):
                self.assertEqual([u.text for u in self.parse(line + "\n").utterances], [line])

    def test_timing_with_text_inside_subtitles_is_kept(self):
        r = self.parse("WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n山田: はい\n\n"
                       "00:00:04.000 --> 00:00:06.000 で開始に決定\n佐藤: 了解\n", "a.vtt")
        texts = " ".join(u.text for u in r.utterances)
        self.assertIn("00:00:04.000 --> 00:00:06.000 で開始に決定", texts)
        self.assertIn("了解", texts)

    def test_cue_settings_still_accepted(self):
        r = self.parse("WEBVTT\n\n00:00:01.000 --> 00:00:03.000 align:start line:0 position:10%\n山田: はい\n", "a.vtt")
        self.assertEqual([(u.time, u.speaker, u.text) for u in r.utterances], [("00:00:01", "山田", "はい")])
        r = self.parse("1\n00:00:01,000 --> 00:00:02,000 X1:100 X2:200 Y1:10 Y2:20\n山田: はい\n", "a.srt")
        self.assertEqual([(u.time, u.speaker, u.text) for u in r.utterances], [("00:00:01", "山田", "はい")])

    def test_timestamps_without_milliseconds_are_not_timing(self):
        self.assertFalse(pt.is_timing_line("00:00:01 --> 00:00:02"))
        self.assertFalse(pt.is_timing_line("00:00:01.000 -> 00:00:02.000"))
        self.assertTrue(pt.is_timing_line("00:00:01.000 --> 00:00:02.000"))
        self.assertFalse(pt.is_timing_line("01.000 --> 02.500"))
        self.assertTrue(pt.is_timing_line("00:01.000 --> 00:02.500"))


class UnreadableFileTest(unittest.TestCase):
    CASES = {
        "a.mp3": (b"ID3\x04\x00\x00\x00\x00\x00\x00" + b"\x00" * 64, "音声・動画"),
        "b.mp3": (b"\xff\xfb\x90\x64" + b"\x00" * 64, "音声・動画"),
        "c.wav": (b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 64, "音声・動画"),
        "d.avi": (b"RIFF\x24\x00\x00\x00AVI LIST" + b"\x00" * 64, "音声・動画"),
        "e.ogg": (b"OggS\x00\x02" + b"\x00" * 64, "音声・動画"),
        "f.flac": (b"fLaC\x00\x00\x00\x22" + b"\x00" * 64, "音声・動画"),
        "g.mp4": (b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00" + b"\x00" * 64, "音声・動画"),
        "h.m4a": (b"\x00\x00\x00\x20ftypM4A \x00\x00\x00\x00" + b"\x00" * 64, "音声・動画"),
        "i.webm": (b"\x1aE\xdf\xa3\x9fB\x86\x81" + b"\x00" * 64, "音声・動画"),
        "j.png": (b"\x89PNG\r\n\x1a\n" + b"\x00" * 64, "画像"),
        "k.jpg": (b"\xff\xd8\xff\xe0\x00\x10JFIF" + b"\x00" * 64, "画像"),
        "l.gif": (b"GIF89a\x01\x00" + b"\x00" * 64, "画像"),
        "m.webp": (b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 64, "画像"),
        "n.heic": (b"\x00\x00\x00\x18ftypheic\x00\x00\x00\x00" + b"\x00" * 64, "画像"),
        "o.bin": (b"\x01\x02\x00\x00\x00\x07\x00\x00\x00\x00\x10\x00\x00\x01" * 10, "文字のファイルではない"),
        "p.aiff": (b"FORM\x00\x00\x10\x00AIFFCOMM" + b"\x00" * 64, "音声・動画"),
    }

    def test_text_that_starts_like_magic_is_read(self):
        # 再レビュー8: 「FORM」「ID3」「ftyp」で始まる文字のメモは、音声と取り違えない
        for text in ("FORMの改修について\n山田: 来週から始めます\n", "ID3タグの件\n山田: 調べます\n",
                     "abcdftyp の話\n山田: はい\n", "FORM AIFF の書式\n山田: はい\n"):
            with self.subTest(text=text[:8]):
                r = pt.parse(text.encode("utf-8"), "memo.txt")
                self.assertEqual(r.utterances[0].text, text.split("\n")[0])
                self.assertEqual(r.utterances[-1].speaker, "山田")

    def test_rejected_with_exit_1_and_reason(self):
        with tempfile.TemporaryDirectory() as tmp:
            for name, (data, words) in self.CASES.items():
                with self.subTest(name=name):
                    path = Path(tmp) / name
                    path.write_bytes(data)
                    proc = run_cli(path)
                    self.assertEqual(proc.returncode, 1)
                    message = proc.stderr.decode("utf-8")
                    self.assertIn(words, message)
                    self.assertEqual(proc.stdout, b"")

    def test_audio_message_guides_to_transcription(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "会議.m4a"
            path.write_bytes(self.CASES["h.m4a"][0])
            message = run_cli(path).stderr.decode("utf-8")
            self.assertIn("音声・動画は読めません。Teams・Zoom・Meet で文字起こしを作ってから渡してください", message)


class ZoomVttTest(unittest.TestCase):
    def test_colon_speakers(self):
        u = parse_file("zoom.vtt").utterances
        self.assertEqual([x.speaker for x in u], ["山田", "佐藤", "Speaker 3"])
        self.assertEqual(u[0].text, "おはようございます。今日はチラシの件です。")
        self.assertEqual(u[1].text, "チラシ案は12/8までに出します。")  # 全角のコロン「：」
        self.assertEqual(u[2].text, "OK, sounds good.")

    def test_no_merge(self):
        u = parse_file("zoom.vtt", merge=False).utterances
        self.assertEqual(len(u), 4)


class BrokenSrtTest(unittest.TestCase):
    def setUp(self):
        self.result = parse_file("broken.srt")
        self.u = self.result.utterances

    def test_format(self):
        self.assertEqual(self.result.fmt, "srt")

    def test_square_bracket_speakers_and_tags(self):
        self.assertEqual(self.u[0].speaker, "山田")
        self.assertEqual(self.u[0].text, "本日の議題は2つです。")
        sato = [x for x in self.u if x.speaker == "佐藤"]
        self.assertTrue(sato)
        for x in sato:
            self.assertNotIn("{", x.text)
            self.assertNotIn("<i>", x.text)

    def test_broken_timestamp_line_kept_whole_as_text(self):
        # 時刻が読めない行は字幕の区切りにせず、そのまま本文として残す
        self.assertEqual((self.u[1].time, self.u[1].speaker, self.u[1].text), (None, None, "00:00:04,500 --> 00:00:0X,000"))
        self.assertEqual((self.u[2].time, self.u[2].speaker, self.u[2].text), (None, "佐藤", "時刻が壊れた行です。"))
        warning = [w for w in self.result.warnings if w.startswith("6行目")]
        self.assertEqual(len(warning), 1)
        self.assertIn("そのまま本文として残しました", warning[0])

    def test_untimed_text_not_merged_into_timed_cue(self):
        self.assertEqual((self.u[3].time, self.u[3].speaker), ("00:00:09", "佐藤"))
        self.assertEqual(self.u[3].text, "字幕の位置の指定は消えます。二行目の本文も残ります。")

    def test_cue_without_timing_kept(self):
        orphan = [x for x in self.u if x.text == "本文だけが残った字幕です。"]
        self.assertEqual(len(orphan), 1)
        self.assertIsNone(orphan[0].time)
        self.assertTrue(any("時刻の行がありません" in w for w in self.result.warnings))

    def test_last_cue(self):
        self.assertEqual((self.u[-1].speaker, self.u[-1].text, self.u[-1].time), ("鈴木", "期限は月末でお願いします。", "00:00:20"))

    def test_no_text_lost(self):
        joined = "".join(x.text for x in self.u)
        for piece in ("本日の議題", "00:00:0X,000", "時刻が壊れた", "字幕の位置", "二行目", "本文だけ", "月末"):
            self.assertIn(piece, joined)


class PlainTextTest(unittest.TestCase):
    def parse_text(self, text, **kwargs):
        return pt.parse(text.encode("utf-8"), "memo.txt", **kwargs).utterances

    def test_speaker_formats(self):
        u = self.parse_text("山田: あ\n佐藤：い\n[鈴木] う\n【高橋】え\n>> 田中: お\n", merge=False)
        self.assertEqual([(x.speaker, x.text) for x in u],
                         [("山田", "あ"), ("佐藤", "い"), ("鈴木", "う"), ("高橋", "え"), ("田中", "お")])

    def test_labels_times_urls_are_not_speakers(self):
        lines = ["決定: 発売は1月", "10:30 休憩", "https://example.com/a", "[拍手]", "・宿題: 見積書", "日時：12/3",
                 "会議名 (2026-12-03 10:00 GMT+09:00) の文字起こし"]
        u = self.parse_text("\n".join(lines) + "\n")
        self.assertTrue(all(x.speaker is None for x in u), [x.speaker for x in u])
        self.assertEqual([x.text for x in u], lines)

    def test_bracket_timestamp_prefix(self):
        u = self.parse_text("[00:01:02] 山田: はい\n00:02:03 佐藤: いいえ\n(1:05) 鈴木：了解\n")
        self.assertEqual([(x.time, x.speaker, x.text) for x in u],
                         [("00:01:02", "山田", "はい"), ("00:02:03", "佐藤", "いいえ"), ("00:01:05", "鈴木", "了解")])

    def test_continuation_and_header_speaker(self):
        u = parse_file("notes.txt").utterances
        self.assertEqual((u[-1].speaker, u[-1].text), ("山田", "見積書を作ります。来週金曜まで。"))
        self.assertEqual(sum(1 for x in u if x.speaker), 1)

    def test_meet_document(self):
        u = parse_file("meet.txt").utterances
        spoken = [(x.time, x.speaker, x.text) for x in u if x.speaker]
        self.assertEqual(spoken[0], ("00:00:00", "山田 太郎", "それでは始めます。"))
        self.assertEqual(spoken[2], ("00:05:00", "佐藤 花子", "次回は12月10日の10時でどうでしょう。"))  # 5分あいたので分ける

    def test_teams_docx_style_headers(self):
        u = parse_file("teams_docx_like.txt").utterances
        spoken = [(x.time, x.speaker, x.text) for x in u if x.speaker]
        self.assertEqual(spoken, [("00:00:03", "山田 太郎", "それでは始めます。"),
                                  ("00:00:13", "佐藤 花子", "試算では3,980円なら利益が出ます。"),
                                  ("00:00:21", "山田 太郎", "では決定とします。")])

    def test_speaker_whitelist(self):
        u = self.parse_text("山田: はい\nポイント2: 価格\n", rules=pt.SpeakerRules(allowed=["山田"]))
        self.assertEqual([x.speaker for x in u], ["山田", None])

    def test_no_speakers(self):
        u = self.parse_text("山田: はい\n", rules=pt.SpeakerRules(enabled=False))
        self.assertEqual((u[0].speaker, u[0].text), (None, "山田: はい"))

    def test_label_line_is_not_continuation(self):
        u = self.parse_text("山田: 見積を出します\n続けて説明します\n決定: 発売は1月\n・宿題あり\n")
        self.assertEqual([(x.speaker, x.text) for x in u],
                         [("山田", "見積を出します続けて説明します"), (None, "決定: 発売は1月"), (None, "・宿題あり")])

    def test_notes_without_speakers_not_merged(self):
        u = self.parse_text("一行目\n二行目\n")
        self.assertEqual([x.text for x in u], ["一行目", "二行目"])

    def test_long_gap_not_merged(self):
        u = self.parse_text("[00:00:01] 山田: 前半\n[00:10:00] 山田: 後半\n")
        self.assertEqual(len(u), 2)

    def test_english_join(self):
        self.assertEqual(pt.smart_join("OK,", "sounds good"), "OK, sounds good")
        self.assertEqual(pt.smart_join("価格は", "3,980円"), "価格は3,980円")


class DocxTest(unittest.TestCase):
    def test_teams_docx(self):
        data = make_docx(["営業定例", "山田 太郎   0:03", "それでは始めます。", "", "佐藤 花子   0:13", "了解です。"])
        result = pt.parse(data, "会議.docx")
        self.assertEqual(result.fmt, "docx")
        spoken = [(x.time, x.speaker, x.text) for x in result.utterances if x.speaker]
        self.assertEqual(spoken, [("00:00:03", "山田 太郎", "それでは始めます。"), ("00:00:13", "佐藤 花子", "了解です。")])

    def test_docx_detected_by_content(self):
        data = make_docx(["山田: はい"])
        self.assertEqual(pt.parse(data, "-").fmt, "docx")


class CliTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_jsonl_output(self):
        out = self.dir / "out.jsonl"
        proc = run_cli(FIXTURES / "teams.vtt", "-o", out)
        self.assertEqual(proc.returncode, 0, proc.stderr.decode())
        rows = [json.loads(line) for line in out.read_text(encoding="utf-8").splitlines()]
        self.assertEqual(set(rows[0]), {"time", "end", "speaker", "text", "line"})
        self.assertIn("読み取り結果", proc.stderr.decode("utf-8"))

    def test_text_output_from_stdin(self):
        proc = run_cli("-", "--to", "text", stdin="山田: はい\n".encode("utf-8"))
        self.assertEqual(proc.returncode, 0)
        self.assertEqual(proc.stdout.decode("utf-8"), "山田: はい\n")

    def test_empty_inputs_fail(self):
        for name, content in (("empty.txt", b""), ("blank.txt", b"\n \n\t\n"), ("header.vtt", b"WEBVTT\n\nNOTE only\n")):
            path = self.dir / name
            path.write_bytes(content)
            proc = run_cli(path)
            self.assertEqual(proc.returncode, 1, name)
            self.assertIn("本文が見つかりませんでした", proc.stderr.decode("utf-8"))

    def test_missing_file(self):
        proc = run_cli(self.dir / "nothing.vtt")
        self.assertEqual(proc.returncode, 1)
        self.assertIn("ファイルが見つかりません", proc.stderr.decode("utf-8"))

    def test_unsupported_formats(self):
        for name, content in (("a.pdf", b"%PDF-1.7 ..."), ("b.docx", b"not a zip"), ("c.doc", b"\xd0\xcf\x11\xe0abc")):
            path = self.dir / name
            path.write_bytes(content)
            proc = run_cli(path)
            self.assertEqual(proc.returncode, 1, name)
            self.assertIn("エラー:", proc.stderr.decode("utf-8"))

    def test_refuses_overwrite(self):
        out = self.dir / "out.txt"
        out.write_text("大事なメモ", encoding="utf-8")
        proc = run_cli(FIXTURES / "zoom.vtt", "-o", out)
        self.assertEqual(proc.returncode, 1)
        self.assertIn("既にあります", proc.stderr.decode("utf-8"))
        self.assertEqual(out.read_text(encoding="utf-8"), "大事なメモ")
        proc = run_cli(FIXTURES / "zoom.vtt", "-o", out, "--overwrite", "--to", "text")
        self.assertEqual(proc.returncode, 0)
        self.assertTrue(out.read_text(encoding="utf-8").startswith("[00:00:01] 山田:"))

    def test_usage_error_in_japanese(self):
        proc = run_cli()
        self.assertEqual(proc.returncode, 2)
        self.assertIn("次の指定が足りません", proc.stderr.decode("utf-8"))

    def test_bad_encoding_name(self):
        proc = run_cli(FIXTURES / "zoom.vtt", "--encoding", "nothing-such")
        self.assertEqual(proc.returncode, 1)
        self.assertIn("知らない名前", proc.stderr.decode("utf-8"))


    def test_size_limit(self):
        # 外部レビュー6: 大きすぎる入力は、読む前に日本語の説明で止まる。--max-mb で上げられる
        big = self.dir / "big.txt"
        big.write_bytes(("山田: " + "あ" * 100 + "\n").encode("utf-8") * 4000)  # 約1.2MB
        proc = run_cli(big, "--max-mb", "1")
        self.assertEqual(proc.returncode, 1)
        err = proc.stderr.decode("utf-8")
        self.assertIn("大きすぎます", err)
        self.assertIn("--max-mb", err)
        proc = run_cli(big, "--max-mb", "2", "-o", self.dir / "ok.jsonl")
        self.assertEqual(proc.returncode, 0, proc.stderr.decode("utf-8"))

    def test_size_limit_stdin(self):
        proc = run_cli("-", "--max-mb", "0.001", stdin=("山田: " + "あ" * 1000 + "\n").encode("utf-8"))
        self.assertEqual(proc.returncode, 1)
        self.assertIn("大きすぎます", proc.stderr.decode("utf-8"))

    def test_default_limit_is_20mb(self):
        import _common
        self.assertEqual(_common.DEFAULT_MAX_MB, 20)


if __name__ == "__main__":
    unittest.main()
