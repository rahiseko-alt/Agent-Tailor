#!/usr/bin/env python3
"""会議の文字起こし（txt・WebVTT・SRT・Word の .docx）を、発言ごとの形にそろえる。

Teams（<v 名前>）、Zoom（名前: 本文）、Google Meet のドキュメント（時刻の行 + 名前: 本文）、
走り書きのメモ（話者なし）を読める。字幕の飾り（<c>・<i>・{\\an8} など）、NOTE・STYLE の塊、
字幕の位置の指定は取り除く。同じ人の続けての発言は1つにまとめる。本文は1文字も捨てない。

使い方:
  python3 parse_transcript.py 会議.vtt                 # JSON Lines を画面に出す
  python3 parse_transcript.py 会議.txt --to text -o 読み取り.txt
  python3 parse_transcript.py - < 貼り付け.txt          # 標準入力から読む

出力（JSON Lines の1行）:
  {"time": "00:01:02", "end": "00:01:09", "speaker": "山田", "text": "本文", "line": 12}
  time・end・speaker は分からなければ null。line は元のファイルの行番号（docx は段落の番号）。

終了コード: 0 = 読めた（注意があれば標準エラーに出す） / 1 = 読めない・中身が無い・書き出せない / 2 = 指定の誤り
"""
from __future__ import annotations

import html
import io
import json
import os
import re
import sys
import zipfile
from dataclasses import dataclass, field
from typing import Optional
from xml.etree import ElementTree as ET

sys.dont_write_bytecode = True  # プラグインのフォルダに __pycache__ を作らない
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import (  # noqa: E402
    EXIT_OK, JpArgumentParser, check_writable, decode_bytes, die, normalize_newlines,
    DEFAULT_MAX_MB, MAX_MB_ENV, positive_mb, read_bytes, setup_stdio, utf16_without_bom, warn, write_text,
)


@dataclass
class Utterance:
    time: Optional[str]
    end: Optional[str]
    speaker: Optional[str]
    text: str
    line: int

    def as_dict(self) -> dict:
        return {"time": self.time, "end": self.end, "speaker": self.speaker, "text": self.text, "line": self.line}


@dataclass
class Result:
    utterances: list = field(default_factory=list)
    warnings: list = field(default_factory=list)
    fmt: str = "txt"
    encoding: str = ""


# ---------------------------------------------------------------- 時刻

_TS = re.compile(r"^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$")


def parse_timestamp(value: str) -> Optional[float]:
    """00:01:02.500・1:02,5・01:02 などを秒にする。読めなければ None。"""
    m = _TS.match(value.strip())
    if not m:
        return None
    hours = int(m.group(1)) if m.group(1) is not None else 0
    minutes, seconds = int(m.group(2)), int(m.group(3))
    # 書き出しの丸めで出る「60秒」「60分」はくり上げて読む。61 以上は壊れているとみなす
    if seconds > 60 or (m.group(1) is not None and minutes > 60):
        return None
    fraction = float("0." + m.group(4)) if m.group(4) else 0.0
    return hours * 3600 + minutes * 60 + seconds + fraction


def format_seconds(seconds: Optional[float]) -> Optional[str]:
    if seconds is None:
        return None
    total = int(seconds)
    return f"{total // 3600:02d}:{total % 3600 // 60:02d}:{total % 60:02d}"


# 字幕の時刻の行。「開始 --> 終了 位置の指定」。次のすべてがそろうときだけ時刻の行とみなす。
# - 矢印は「-->」
# - 開始と終了が、ミリ秒まである時刻（00:00:01.000・00:01.000・00:00:01,000）で、どちらも時刻として読める
# - 後ろに何かあれば、すべて「名前:値」の形（WebVTT の位置の指定 align:start line:0 など）
# そうでない行（「3 --> 5 の順に入れ替える」「10:00 -> 10:30 に変更」「9:30 --> 10:00 で開始」や壊れた時刻）は、
# 字幕の区切りとはみなさず、その行をそのまま本文として残す
_CAPTION_TS = r"(?:\d{1,3}:)?\d{1,2}:\d{1,2}[.,]\d{1,3}"
_TIMING = re.compile(rf"^\s*(?P<start>{_CAPTION_TS})\s*-->\s*(?P<end>{_CAPTION_TS})(?P<settings>\s.*)?$")
_CUE_SETTING = re.compile(r"^[A-Za-z][A-Za-z0-9_-]*:\S+$")


def _match_timing(line: str):
    m = _TIMING.match(line)
    if not m or parse_timestamp(m.group("start")) is None or parse_timestamp(m.group("end")) is None:
        return None
    settings = (m.group("settings") or "").split()
    if not all(_CUE_SETTING.match(token) for token in settings):
        return None  # 後ろに本文がある。時刻の行ではない
    return m


def is_timing_line(line: str) -> bool:
    return _match_timing(line) is not None


# ---------------------------------------------------------------- 話者

# 話者の名前ではない、メモの見出しによく使う言葉
_LABELS = {
    "決定", "決定事項", "宿題", "宿題一覧", "todo", "to do", "課題", "議題", "議事", "注意", "メモ", "備考", "参考",
    "結論", "日時", "日付", "時間", "時刻", "場所", "会場", "参加者", "出席者", "欠席者", "参加", "出席", "欠席",
    "会議名", "件名", "次回", "期限", "期日", "締切", "締め切り", "担当", "担当者", "補足", "質問", "回答", "q", "a",
    "目的", "概要", "内容", "理由", "結果", "予定", "確認", "要点", "保留", "記録", "記録者", "作成者", "書記", "司会",
    "進行", "note", "例", "背景", "方針", "対応", "状況", "問題", "案", "提案", "金額", "予算", "費用", "開始", "終了",
    "url", "re", "fw", "fwd", "cc", "to", "from", "subject", "date", "宛先", "差出人", "tel", "fax", "mail", "email",
    "電話", "住所", "ポイント", "まとめ", "要約", "次のステップ", "ネクストアクション", "アクション", "結論として",
}
_LABEL_SUFFIXES = ("事項", "予定", "内容", "一覧", "日時", "期限", "結果", "方針", "概要", "目的", "理由", "課題",
                   "議題", "備考", "補足", "要点", "メモ", "宿題")
_BULLET = re.compile(r"^[\-*・●■◆□○◎※#>＞•◇▼▲→]")
_SENTENCE_MARKS = re.compile(r"[。、！？!?「」『』]")
_TIMESTAMPISH = re.compile(r"^[\d:.,\s]+$")


def looks_like_speaker(name: str) -> bool:
    name = name.strip()
    if not 1 <= len(name) <= 30:
        return False
    if _TIMESTAMPISH.match(name) or _BULLET.match(name) or _SENTENCE_MARKS.search(name):
        return False
    if "http" in name.lower() or "/" in name or "@" in name:
        return False
    if len(name.split()) > 4:
        return False
    lowered = name.lower()
    if lowered in _LABELS or name.endswith(_LABEL_SUFFIXES):
        return False
    return True


class SpeakerRules:
    """話者の読み取り方。allowed を渡すと、その名前だけを話者とみなす。"""

    def __init__(self, enabled: bool = True, allowed: Optional[list] = None):
        self.enabled = enabled
        self.allowed = [a.strip() for a in allowed if a.strip()] if allowed else None

    def accept(self, name: str) -> bool:
        if not self.enabled:
            return False
        name = name.strip()
        if self.allowed is not None:
            return name in self.allowed
        return looks_like_speaker(name)


_PREFIX_PATTERNS = [
    re.compile(r"^\[(?P<name>[^\]]{1,30})\]\s*(?P<text>.*)$"),
    re.compile(r"^【(?P<name>[^】]{1,30})】\s*(?P<text>.*)$"),
    re.compile(r"^(?P<name>[^:：\[\]【】]{1,30}?)\s*[:：](?P<text>.*)$"),
]


def split_speaker(line: str, rules: SpeakerRules) -> tuple:
    """「山田: 本文」「山田：本文」「[山田] 本文」「【山田】本文」から（話者, 本文）を取り出す。

    話者が見つからなければ（None, 元の行）。本文が空なら（話者, ""）。
    """
    stripped = line.strip()
    if stripped.startswith(">>"):
        stripped = stripped[2:].strip()
    for pattern in _PREFIX_PATTERNS:
        m = pattern.match(stripped)
        if not m:
            continue
        name, text = m.group("name").strip(), m.group("text")
        if pattern is _PREFIX_PATTERNS[2]:
            # 10:30 のような時刻や https:// を話者と取り違えない
            if (re.search(r"\d$", name) and re.match(r"\d", text)) or text.startswith("//"):
                return None, line.strip()
        elif not text.strip():
            # [拍手] だけの行は話者ではなく本文
            return None, line.strip()
        if rules.accept(name):
            return name, text.strip()
        return None, line.strip()
    return None, line.strip()


# ---------------------------------------------------------------- 文字の後始末

_CJK = re.compile(r"[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]")


def join_parts(parts: list) -> str:
    """続けての発言をつなぐ。日本語の境目は空白なし、英数字どうしは空白1つ。最後に1回だけつなぐので長くても速い。"""
    out: list = []
    prev = ""
    for part in parts:
        if not part:
            continue
        if out and not (_CJK.match(prev[-1]) or _CJK.match(part[0])):
            out.append(" ")
        out.append(part)
        prev = part
    return "".join(out)


def smart_join(left: str, right: str) -> str:
    return join_parts([left, right])


_RUBY_TEXT = re.compile(r"<rt>.*?</rt>|<rp>.*?</rp>", re.S)
_TAG = re.compile(r"<[^>\n]*>")
_ASS = re.compile(r"\{\\[^}]*\}")
_SPACES = re.compile(r"[ \t\u00a0\u3000]+")


def clean_caption_text(text: str) -> str:
    text = _RUBY_TEXT.sub("", text)
    text = _TAG.sub("", text)
    text = _ASS.sub("", text)
    text = html.unescape(text)
    text = text.replace("\u200e", "").replace("\u200f", "")
    return _SPACES.sub(" ", text).strip()


def clean_plain_text(text: str) -> str:
    return _SPACES.sub(" ", text.replace("\t", " ")).strip()


# ---------------------------------------------------------------- 字幕（VTT・SRT）

_CUE_ID = re.compile(r"^[A-Za-z0-9_\-./:#]+$")  # 字幕の番号・名札（英数字だけ）。日本語や空白があれば本文として残す
_VOICE = re.compile(r"(<v(?:\.[^\s>]*)?(?:\s+[^>]*)?>|</v>)")


def split_cue(cue_lines: list, rules: SpeakerRules) -> list:
    """1つの字幕の本文を（話者, 本文）の並びにする。1つの字幕に複数の話者がいてもよい。"""
    raw = "\n".join(cue_lines)
    segments = []
    if "<v" in raw:
        speaker = None
        current: list = []
        for token in _VOICE.split(raw):
            if not token:
                continue
            if token.startswith("<v"):
                if current:
                    segments.append((speaker, current))
                inner = re.sub(r"^<v(?:\.[^\s>]*)?", "", token)[:-1]
                name = html.unescape(inner).strip()
                speaker = name if (name and rules.enabled) else None
                current = []
            elif token == "</v>":
                continue
            else:
                current.extend(token.split("\n"))
        if current:
            segments.append((speaker, current))
        out = []
        for speaker, lines in segments:
            text = join_parts([clean_caption_text(line) for line in lines])
            if text:
                out.append((speaker, text))
        return out

    pieces: list = []  # [話者, [本文の断片]]
    for line in cue_lines:
        cleaned = clean_caption_text(line)
        if not cleaned:
            continue
        speaker, text = split_speaker(cleaned, rules)
        if speaker is not None or not pieces:
            pieces.append([speaker, [text]])
        else:
            pieces[-1][1].append(text)
    return [(s, t) for s, t in ((s, join_parts(p)) for s, p in pieces) if t]


def parse_captions(text: str, fmt: str, rules: SpeakerRules, result: Result) -> None:
    lines = text.split("\n")
    n = len(lines)
    i = 0
    state = "between"  # between / cue / skip
    cue = None  # (line_no, start, end, text_lines)
    header_seen = False

    def close():
        nonlocal cue
        if cue is None:
            return
        line_no, start, end, body = cue
        for speaker, utter in split_cue(body, rules):
            result.utterances.append(Utterance(format_seconds(start), format_seconds(end), speaker, utter, line_no))
        cue = None

    def next_is_timing(idx: int) -> bool:
        return idx + 1 < n and is_timing_line(lines[idx + 1])

    def start_cue(idx: int) -> None:
        nonlocal cue
        m = _match_timing(lines[idx])
        cue = (idx + 1, parse_timestamp(m.group("start")), parse_timestamp(m.group("end")), [])

    def warn_arrow(idx: int) -> None:
        if "->" in lines[idx]:
            result.warnings.append(f"{idx + 1}行目: 時刻が読めない行があります（{lines[idx].strip()}）。"
                                   "字幕の区切りとはみなさず、この行をそのまま本文として残しました")

    while i < n:
        line = lines[i]
        stripped = line.strip()
        if not stripped:
            close()
            state = "between"
            i += 1
            continue
        if state == "skip":
            if is_timing_line(stripped):
                # 見出しや NOTE の後に空行が無くても、字幕を捨てない
                start_cue(i)
                state = "cue"
            i += 1
            continue
        if state == "between":
            word = stripped.split()[0] if stripped.split() else ""
            if not header_seen and not result.utterances and cue is None and stripped.startswith("WEBVTT"):
                header_seen = True
                state = "skip"
            elif fmt == "vtt" and word in ("NOTE", "STYLE", "REGION") and not is_timing_line(stripped):
                state = "skip"
            elif is_timing_line(stripped):
                start_cue(i)
                state = "cue"
            elif next_is_timing(i) and _CUE_ID.match(stripped):
                pass  # 字幕の番号や名札（Teams の長い番号など）は捨てる
            elif stripped.isdigit() and i + 1 < n and lines[i + 1].strip():
                # 字幕の番号の後に時刻の行が無い。番号は字幕の区切りなので捨て、続く本文は時刻なしで残す
                result.warnings.append(f"{i + 1}行目: 番号 {stripped} の後に時刻の行がありません。続く本文は時刻なしで残しました")
                cue = (i + 2, None, None, [])
                state = "cue"
            else:
                warn_arrow(i)
                if "->" not in line:
                    result.warnings.append(f"{i + 1}行目: 時刻の無い字幕があります。本文は時刻なしで残しました")
                cue = (i + 1, None, None, [line])
                state = "cue"
            i += 1
            continue
        # state == "cue"
        if is_timing_line(stripped):
            close()
            start_cue(i)
        elif stripped.isdigit() and next_is_timing(i):
            close()
            state = "between"
        else:
            warn_arrow(i)
            cue[3].append(line)
        i += 1
    close()


# ---------------------------------------------------------------- 文字のファイル（txt・docx）

_TS_BODY = r"(?:\d{1,3}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?"
_TS_ONLY = re.compile(rf"^[\[(（]?\s*({_TS_BODY})\s*[\])）]?$")
_TS_BRACKET_PREFIX = re.compile(rf"^[\[(（]\s*({_TS_BODY})\s*[\])）]\s*(.*)$")
_TS_PLAIN_PREFIX = re.compile(r"^(\d{1,3}:\d{2}:\d{2}(?:[.,]\d{1,3})?)\s+(.*)$")
_NAME_THEN_TS = re.compile(rf"^(.{{1,30}}?)\s+[\[(（]?({_TS_BODY})[\])）]?$")


# 時刻の後ろが「--> 00:00:02」「〜 10:30」のように、もう1つの時刻へ続くとき（時間の幅）
_TIME_RANGE_REST = re.compile(r"^\s*(?:-*>|→|〜|~|-|–|—|―)\s*\d{1,3}:\d{2}")
# 時刻と話者の間の区切り（「00:00:05 - 山田: はじめます」）
_TS_SEPARATOR = re.compile(r"^[-–—―]\s*")
_LIST_MARK = re.compile(r"^(?:\d{1,3}[.)．）]|[(（]\d{1,3}[)）])")


def _structured(line: str) -> bool:
    """見出し・箇条書き・「項目: 値」の行か。"""
    return bool(re.match(r"^[^:：]{1,30}[:：]", line) or _BULLET.match(line) or _LIST_MARK.match(line)
                or line.startswith(("[", "【")))


def parse_plain(text: str, rules: SpeakerRules, result: Result) -> None:
    lines = text.split("\n")
    # 「名前 0:03」だけの行を見出しとみなすのは、その形が2回以上あるときだけ（メモの見出しと取り違えない）
    name_ts = sum(1 for ln in lines if _NAME_THEN_TS.match(ln.strip()) and rules.accept(_NAME_THEN_TS.match(ln.strip()).group(1)))
    current_time = None
    header_speaker = None
    prev: Optional[Utterance] = None  # 空行が無く続いている直前の発言

    for idx, raw in enumerate(lines, start=1):
        line = clean_plain_text(raw)
        if not line:
            header_speaker = None
            prev = None
            continue
        m = _TS_ONLY.match(line)
        if m:
            current_time = format_seconds(parse_timestamp(m.group(1))) or current_time
            prev = None
            continue
        m = _NAME_THEN_TS.match(line)
        if m and name_ts >= 2 and rules.accept(m.group(1)):
            header_speaker = m.group(1).strip()
            current_time = format_seconds(parse_timestamp(m.group(2))) or current_time
            prev = None
            continue

        time = current_time
        body = line
        has_own_time = False
        m = _TS_BRACKET_PREFIX.match(body) or _TS_PLAIN_PREFIX.match(body)
        if m and _TIME_RANGE_REST.match(m.group(2)):
            m = None  # 「00:00:01.000 --> 00:00:02.000 で開始」のような時間の幅は、行ごと本文に残す
        if m and parse_timestamp(m.group(1)) is not None:
            time = format_seconds(parse_timestamp(m.group(1)))
            body = _TS_SEPARATOR.sub("", m.group(2).strip(), count=1)  # 「00:00:05 - 山田: …」の「- 」
            has_own_time = True
            if not body:
                current_time = time
                continue
        speaker, body = split_speaker(body, rules)
        if speaker is not None and not body:
            header_speaker = speaker
            prev = None
            continue
        if speaker is None and header_speaker is not None:
            speaker = header_speaker
        if speaker is None and prev is not None and prev.speaker is not None and not has_own_time and not _structured(body):
            # 空行なしで続く行は、直前の人の発言の続き（「決定: …」や箇条書きは続きにしない）。後でまとめる
            speaker, time = prev.speaker, prev.time
        utter = Utterance(time, None, speaker, body, idx)
        result.utterances.append(utter)
        prev = utter


def docx_to_text(data: bytes) -> str:
    """Word（.docx）の本文を段落ごとの行にする。Teams の文字起こしの .docx も読める。"""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            try:
                info = archive.getinfo("word/document.xml")
            except KeyError:
                die("Word（.docx）の本文が見つかりません。Word で開いて保存し直すか、文字をコピーして貼り付けてください")
            if info.file_size > 50 * 1024 * 1024:
                die("Word ファイルの本文が大きすぎます（50MB 超）。文字だけを .txt で保存してください")
            xml = archive.read(info)
    except zipfile.BadZipFile:
        die("Word ファイル（.docx）として開けません。壊れているか、別の形式です")
    if b"<!DOCTYPE" in xml[:2048]:
        die("Word ファイルの中身が想定と違います（DOCTYPE があります）。文字をコピーして貼り付けてください")
    try:
        root = ET.fromstring(xml)
    except ET.ParseError:
        die("Word ファイルの本文が壊れていて読めません。Word で開いて保存し直してください")
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    paragraphs = []
    for para in root.iter(w + "p"):
        parts = []
        for node in para.iter():
            if node.tag == w + "t":
                parts.append(node.text or "")
            elif node.tag == w + "tab":
                parts.append("\t")
            elif node.tag in (w + "br", w + "cr"):
                parts.append("\n")
        paragraphs.append("".join(parts))
    return "\n".join(paragraphs)


# ---------------------------------------------------------------- 形式の判定とまとめ

AUDIO_VIDEO = "音声・動画は読めません。Teams・Zoom・Meet で文字起こしを作ってから渡してください"
IMAGE = ("画像は読めません。メモの写真なら、会話に画像をそのまま貼れば Claude が文字を書き起こせます。"
         "書き起こした文字か、文字起こしのファイルを渡してください")
BINARY = "文字のファイルではないため読めません。文字起こしの .txt・.vtt・.srt・.docx か、貼り付けた文字を渡してください"
_IMAGE_BRANDS = (b"heic", b"heix", b"heim", b"heis", b"mif1", b"msf1", b"avif", b"avis")


def reject_unreadable(data: bytes) -> None:
    """音声・動画・画像・PDF・古い Office など、文字でないファイルなら日本語の理由を出して止まる。"""
    head = data[:16]
    if head.startswith(b"%PDF"):
        die("PDF は直接読めません。PDF を開いて文字をコピーし、貼り付けてください")
    if head.startswith(b"\xd0\xcf\x11\xe0"):
        die("古い Word（.doc）や Excel の形式は直接読めません。.docx か .txt で保存し直してください")
    if head.startswith((b"\x89PNG", b"\xff\xd8\xff", b"GIF87a", b"GIF89a", b"II*\x00", b"MM\x00*")):
        die(IMAGE)
    if head.startswith(b"RIFF"):
        die(IMAGE if head[8:12] == b"WEBP" else AUDIO_VIDEO)
    if head.startswith(b"\x00\x00") and head[4:8] == b"ftyp":
        # MP4・MOV・M4A・HEIC は、先頭4バイトが箱の大きさ（小さい数なので 00 00 で始まる）、続いて ftyp
        die(IMAGE if head[8:12] in _IMAGE_BRANDS else AUDIO_VIDEO)
    if head.startswith(b"ID3") and len(head) >= 5 and 2 <= head[3] <= 4 and head[4] < 0xFF:
        die(AUDIO_VIDEO)  # MP3 の ID3 タグ（ID3 の後に版の番号 2〜4）
    if head.startswith(b"FORM") and head[8:12] in (b"AIFF", b"AIFC"):
        die(AUDIO_VIDEO)  # AIFF の音声
    if head.startswith((b"OggS", b"fLaC", b"\x1aE\xdf\xa3", b"#!AMR", b"\x30\x26\xb2\x75")):
        die(AUDIO_VIDEO)
    if len(head) >= 2 and head[0] == 0xFF and head[1] & 0xE0 == 0xE0 and head[1] not in (0xFE, 0xFF):
        die(AUDIO_VIDEO)  # MP3・AAC のフレームの頭
    if b"\x00" in data[:4096] and not head.startswith((b"\xff\xfe", b"\xfe\xff", b"\x00\x00\xfe\xff")):
        if utf16_without_bom(data) is None:
            die(BINARY)  # UTF-16（BOM なし）の並び方でない NUL は、文字のファイルではない


def detect_format(path: str, data: bytes, text: Optional[str]) -> str:
    ext = os.path.splitext(path)[1].lower() if path != "-" else ""
    if data.startswith(b"PK\x03\x04") or ext == ".docx":
        return "docx"
    head = [ln.strip() for ln in (text or "").split("\n") if ln.strip()][:80]
    if head and head[0].startswith("WEBVTT"):
        return "vtt"
    if any(is_timing_line(ln) for ln in head):
        if ext == ".vtt":
            return "vtt"
        if ext == ".srt" or any(re.search(r"\d,\d{1,3}\s*-->", ln) for ln in head):
            return "srt"
        return "vtt"
    if ext in (".vtt", ".srt"):
        return ext[1:]
    return "txt"


MERGE_MAX_SECONDS = 60   # 1つにまとめた発言の長さの上限（始まりから終わりまで）
MERGE_MAX_CHARS = 400    # 1つにまとめた発言の文字数の上限


def merge_same_speaker(utterances: list) -> list:
    """同じ人の続けての発言を1つにする。

    まとめると60秒か400文字を超えるときは、そこで分ける（時刻を手がかりに元の発言をたどれるように）。
    """
    merged: list = []
    parts: list = []
    length = 0
    for u in utterances:
        last = merged[-1] if merged else None
        # 時刻のある発言と無い発言はまとめない（時刻を取り違えないように）
        if last is not None and u.speaker is not None and u.speaker == last.speaker and (last.time is None) == (u.time is None):
            first = parse_timestamp(last.time) if last.time else None
            upto = parse_timestamp(u.end or u.time) if (u.end or u.time) else None
            short_enough = first is None or upto is None or upto - first <= MERGE_MAX_SECONDS
            if short_enough and length + len(u.text) <= MERGE_MAX_CHARS:
                parts[-1].append(u.text)
                length += len(u.text)
                last.end = u.end or last.end
                continue
        merged.append(Utterance(u.time, u.end, u.speaker, u.text, u.line))
        parts.append([u.text])
        length = len(u.text)
    for utter, pieces in zip(merged, parts):
        utter.text = join_parts(pieces)
    return merged


def parse(data: bytes, path: str = "-", fmt: str = "auto", encoding: str = "auto",
          rules: Optional[SpeakerRules] = None, merge: bool = True) -> Result:
    """バイト列を読み取って Result を返す。テストや他のスクリプトからも使う。"""
    rules = rules or SpeakerRules()
    result = Result()
    if not data.startswith(b"PK\x03\x04"):
        reject_unreadable(data)
    if fmt == "docx" or (fmt == "auto" and detect_format(path, data, None) == "docx"):
        text = normalize_newlines(docx_to_text(data))
        result.fmt, result.encoding = "docx", "Word（.docx）"
        parse_plain(text, rules, result)
    else:
        try:
            text, result.encoding = decode_bytes(data, encoding)
        except ValueError as exc:
            die(str(exc))
        text = normalize_newlines(text)
        if "\ufffd" in text and "置き換え" in result.encoding:
            result.warnings.append("文字コードが判定できず、読めない文字を「\ufffd」に置き換えました。--encoding cp932 などを試してください")
        result.fmt = detect_format(path, data, text) if fmt == "auto" else fmt
        if result.fmt in ("vtt", "srt"):
            parse_captions(text, result.fmt, rules, result)
        else:
            parse_plain(text, rules, result)
    if merge:
        result.utterances = merge_same_speaker(result.utterances)
    return result


def summary(result: Result) -> str:
    counts: dict = {}
    for u in result.utterances:
        key = u.speaker or "話者不明"
        counts[key] = counts.get(key, 0) + 1
    speakers = [k for k in counts if k != "話者不明"]
    who = "・".join(f"{k} {v}件" for k, v in counts.items())
    times = [u.time for u in result.utterances if u.time]
    span = f"{times[0]}〜{max(times)}" if times else "時刻なし"
    names = {"vtt": "WebVTT", "srt": "SRT", "txt": "文字", "docx": "Word"}
    return (f"読み取り結果: 形式 {names.get(result.fmt, result.fmt)}・文字コード {result.encoding}・"
            f"発言 {len(result.utterances)}件・話者 {len(speakers)}人（{who}）・時間 {span}")


def to_text_lines(utterances: list) -> str:
    out = []
    for u in utterances:
        prefix = f"[{u.time}] " if u.time else ""
        out.append(f"{prefix}{u.speaker or '（話者不明）'}: {u.text}")
    return "\n".join(out) + ("\n" if out else "")


def to_jsonl(utterances: list) -> str:
    return "".join(json.dumps(u.as_dict(), ensure_ascii=False) + "\n" for u in utterances)


def main(argv: Optional[list] = None) -> int:
    setup_stdio()
    ap = JpArgumentParser(description="会議の文字起こし（txt・VTT・SRT・docx）を発言ごとにそろえる")
    ap.add_argument("input", help="読むファイル。- なら標準入力")
    ap.add_argument("--format", choices=["auto", "txt", "vtt", "srt", "docx"], default="auto",
                    help="ファイルの形式（既定: 自動で判定）")
    ap.add_argument("--encoding", default="auto", help="文字コード（既定: 自動。例: utf-8, cp932）")
    ap.add_argument("--to", choices=["jsonl", "text"], default="jsonl", help="出力の形（既定: jsonl）")
    ap.add_argument("-o", "--output", default="-", help="書き出すファイル（既定: 画面）")
    ap.add_argument("--overwrite", action="store_true", help="出力先のファイルが既にあれば置き換える")
    ap.add_argument("--no-merge", action="store_true", help="同じ人の続けての発言をまとめない")
    ap.add_argument("--speakers", help="話者の名前をカンマ区切りで指定（この名前だけを話者とみなす）")
    ap.add_argument("--no-speakers", action="store_true", help="話者を読み取らない（すべて本文として扱う）")
    ap.add_argument("--quiet", action="store_true", help="読み取り結果のまとめと注意を出さない")
    ap.add_argument("--max-mb", type=positive_mb, default=None,
                    help=f"読むファイルの大きさの上限（MB。既定: {DEFAULT_MAX_MB}。環境変数 {MAX_MB_ENV} でも変えられる）")
    args = ap.parse_args(argv)

    check_writable(args.output, args.overwrite)  # 読む前に、上書きしないかを確かめる
    data = read_bytes(args.input, args.max_mb)
    allowed = re.split(r"[,、，]", args.speakers) if args.speakers else None
    rules = SpeakerRules(enabled=not args.no_speakers, allowed=allowed)
    result = parse(data, args.input, args.format, args.encoding, rules, merge=not args.no_merge)
    if not result.utterances:
        die("文字起こしの本文が見つかりませんでした（空のファイルか、字幕の本文がありません）")

    body = to_jsonl(result.utterances) if args.to == "jsonl" else to_text_lines(result.utterances)
    write_text(args.output, body, overwrite=args.overwrite)
    if not args.quiet:
        print(summary(result), file=sys.stderr)
        for message in result.warnings[:20]:
            warn(message)
        if len(result.warnings) > 20:
            warn(f"ほかに {len(result.warnings) - 20}件の注意があります")
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
