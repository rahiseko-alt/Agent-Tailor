"""議事録メーカーのスクリプトが共通で使う部品（Python 標準ライブラリだけ）。

- 文字コードの自動判定つきの読み込み（UTF-8・BOM付き・UTF-16・Shift_JIS・EUC-JP）。大きすぎるファイルは読まずに止まる（既定 20MB）
- 日本語のエラーメッセージを出す引数の読み取り
- 既にあるファイルを黙って上書きしない書き出し（途中で止まっても壊れたファイルを残さない）
"""
from __future__ import annotations

import argparse
import datetime as _dt
import os
import re
import sys
import tempfile
from typing import NoReturn, Optional

# 終了コード（全スクリプトで共通）
EXIT_OK = 0
EXIT_ERROR = 1  # 入力が読めない・中身が無い・出力先に書けないなど
EXIT_USAGE = 2  # 指定のしかたの誤り

WEEKDAYS = "月火水木金土日"


def setup_stdio() -> None:
    """標準出力と標準エラーを UTF-8 にする（Windows でも文字化けで止まらないように）。"""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass


def die(message: str, code: int = EXIT_ERROR) -> NoReturn:
    print(f"エラー: {message}", file=sys.stderr)
    sys.exit(code)


def warn(message: str) -> None:
    print(f"注意: {message}", file=sys.stderr)


_ARGPARSE_JA = [
    (r"the following arguments are required: (.*)", "次の指定が足りません: {0}"),
    (r"unrecognized arguments: (.*)", "知らない指定があります: {0}"),
    (r"argument (\S+): invalid choice: (.*?) \(choose from (.*)\)", "{0} に {1} は使えません。使えるのは {2} です"),
    (r"argument (\S+): expected one argument", "{0} の後に値を書いてください"),
    (r"argument (\S+): (.*)", "{0} の指定が正しくありません: {1}"),
]


class JpArgumentParser(argparse.ArgumentParser):
    """エラーを日本語で出す引数の読み取り。終了コードは 2。"""

    def error(self, message: str) -> NoReturn:  # type: ignore[override]
        for pattern, template in _ARGPARSE_JA:
            m = re.fullmatch(pattern, message)
            if m:
                message = template.format(*m.groups())
                break
        self.print_usage(sys.stderr)
        print(f"エラー: {message}（-h で使い方を表示します）", file=sys.stderr)
        sys.exit(EXIT_USAGE)


def iso_date(value: str) -> _dt.date:
    """argparse 用: YYYY-MM-DD（2026/12/03 も可）を日付にする。"""
    text = value.strip().replace("/", "-")
    try:
        return _dt.date.fromisoformat(text)
    except ValueError:
        m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", text)
        if m:
            try:
                return _dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
            except ValueError:
                pass
        raise argparse.ArgumentTypeError(f"日付は 2026-12-03 の形で書いてください（受け取った値: {value}）")


def weekday_ja(day: _dt.date) -> str:
    return WEEKDAYS[day.weekday()]


# ---------------------------------------------------------------- 読み込み

def _halfwidth_kana_ratio(text: str) -> float:
    non_ascii = [c for c in text if ord(c) > 0x7F]
    if not non_ascii:
        return 0.0
    kana = sum(1 for c in non_ascii if "\uff61" <= c <= "\uff9f")
    return kana / len(non_ascii)


def utf16_without_bom(data: bytes) -> Optional[str]:
    """BOM の無い UTF-16 らしければ、その文字コードの名前を返す（NUL が1つおきに並ぶ）。"""
    sample = data[:4096]
    if len(sample) < 4 or b"\x00" not in sample:
        return None
    even, odd = sample[0::2].count(0), sample[1::2].count(0)
    half = len(sample) / 2
    if odd >= half * 0.1 and even <= half * 0.01:
        return "utf-16-le"
    if even >= half * 0.1 and odd <= half * 0.01:
        return "utf-16-be"
    return None


def _kana_ratio(text: str) -> float:
    """ひらがな・全角カタカナの割合（全角の文字の中で）。日本語の文章ならふつう 1 割を超える。"""
    wide = [c for c in text if ord(c) > 0x7F and not ("\uff61" <= c <= "\uff9f")]
    if not wide:
        return 0.0
    return sum(1 for c in wide if "\u3040" <= c <= "\u30ff") / len(wide)


def decode_bytes(data: bytes, encoding: str = "auto") -> tuple[str, str]:
    """バイト列を文字にする。戻り値は（文字, 文字コードの名前）。

    encoding に auto 以外を指定したときは、その文字コードで読めなければ ValueError。
    auto のときは BOM → UTF-8 → UTF-16（BOM なし）→ Shift_JIS → EUC-JP の順に試し、
    どれでも読めなければ読めない文字を置き換えて UTF-8 として読む。
    """
    if encoding and encoding.lower() != "auto":
        try:
            return data.decode(encoding), encoding
        except LookupError:
            raise ValueError(f"文字コード「{encoding}」は知らない名前です。utf-8・cp932・euc-jp・utf-16 などを指定してください")
        except UnicodeDecodeError as exc:
            raise ValueError(f"文字コード「{encoding}」では読めませんでした（{exc.start} バイト目）。--encoding auto を試してください")

    boms = [
        (b"\xef\xbb\xbf", "utf-8-sig", "UTF-8（BOM付き）"),
        (b"\xff\xfe\x00\x00", "utf-32", "UTF-32"),
        (b"\x00\x00\xfe\xff", "utf-32", "UTF-32"),
        (b"\xff\xfe", "utf-16", "UTF-16"),
        (b"\xfe\xff", "utf-16", "UTF-16"),
    ]
    for bom, codec, label in boms:
        if data.startswith(bom):
            try:
                return data.decode(codec), label
            except UnicodeDecodeError:
                break
    codec = utf16_without_bom(data)
    if codec:
        try:
            return data.decode(codec), "UTF-16"
        except UnicodeDecodeError:
            pass
    try:
        return data.decode("utf-8"), "UTF-8"
    except UnicodeDecodeError:
        pass
    try:
        text = data.decode("cp932")
        if _halfwidth_kana_ratio(text) > 0.3:
            # 半角カナが多いときは EUC-JP の取り違えかもしれない。ただし EUC-JP として読んだ結果に
            # ひらがな・カタカナがほとんど無ければ、半角カナだけの Shift_JIS とみなす（社内の古い書類に多い）
            try:
                euc = data.decode("euc_jp")
                if _kana_ratio(euc) >= 0.1:
                    return euc, "EUC-JP"
            except UnicodeDecodeError:
                pass
        return text, "Shift_JIS（cp932）"
    except UnicodeDecodeError:
        pass
    try:
        return data.decode("euc_jp"), "EUC-JP"
    except UnicodeDecodeError:
        pass
    return data.decode("utf-8", errors="replace"), "UTF-8（読めない文字を「\ufffd」に置き換え）"


DEFAULT_MAX_MB = 20  # 読むファイルの大きさの上限（MB）。会議の文字起こしは、長い会議でもふつう数 MB まで
MAX_MB_ENV = "MINUTES_MAKER_MAX_MB"  # この名前の環境変数でも上限を変えられる


def max_input_mb(value: Optional[float] = None) -> float:
    """読む大きさの上限（MB）。指定 → 環境変数 MINUTES_MAKER_MAX_MB → 既定の 20MB の順に決める。"""
    if value is not None:
        return value
    raw = os.environ.get(MAX_MB_ENV, "").strip()
    try:
        number = float(raw) if raw else DEFAULT_MAX_MB
    except ValueError:
        number = DEFAULT_MAX_MB
    return number if number > 0 else DEFAULT_MAX_MB


def positive_mb(value: str) -> float:
    """argparse 用: 0 より大きい MB の数。"""
    try:
        number = float(value)
    except ValueError:
        number = 0
    if number <= 0:
        raise argparse.ArgumentTypeError(f"0 より大きい数（MB）で書いてください（受け取った値: {value}）")
    return number


def _too_big(path: str, limit_mb: float) -> NoReturn:
    shown = f"{limit_mb:g}"
    die(f"ファイルが大きすぎます（上限 {shown}MB）: {path}\n"
        "  会議ごとに分けたファイルにするか、本当にこの大きさで読むときは --max-mb 50 のように上限を上げてください"
        f"（環境変数 {MAX_MB_ENV} でも変えられます）。")


def read_bytes(path: str, max_mb: Optional[float] = None) -> bytes:
    """ファイル（"-" なら標準入力）をバイト列で読む。読めない・大きすぎるときは日本語で止まる。"""
    limit_mb = max_input_mb(max_mb)
    limit = int(limit_mb * 1024 * 1024)
    if path == "-":
        data = sys.stdin.buffer.read(limit + 1)
        if len(data) > limit:
            _too_big("標準入力", limit_mb)
        return data
    if not os.path.exists(path):
        die(f"ファイルが見つかりません: {path}")
    if os.path.isdir(path):
        die(f"フォルダではなくファイルを指定してください: {path}")
    try:
        if os.path.getsize(path) > limit:
            _too_big(path, limit_mb)
        with open(path, "rb") as fh:
            data = fh.read(limit + 1)  # 読んでいる間に大きくなっても、上限より先は読まない
    except OSError as exc:
        die(f"ファイルを開けません: {path}（{exc.strerror}）")
    if len(data) > limit:
        _too_big(path, limit_mb)
    return data


def normalize_newlines(text: str) -> str:
    """CRLF・CR を LF にそろえ、BOM の文字を取り除く。"""
    return text.replace("\r\n", "\n").replace("\r", "\n").replace("\ufeff", "")


def read_text(path: str, encoding: str = "auto", max_mb: Optional[float] = None) -> tuple[str, str]:
    data = read_bytes(path, max_mb)
    try:
        text, label = decode_bytes(data, encoding)
    except ValueError as exc:
        die(str(exc))
    return normalize_newlines(text), label


# ---------------------------------------------------------------- 書き出し

def check_writable(path: str, overwrite: bool) -> None:
    if path == "-":
        return
    if os.path.isdir(path):
        die(f"出力先がフォルダです。ファイル名まで指定してください: {path}")
    if os.path.exists(path) and not overwrite:
        die(f"出力先のファイルが既にあります: {path}\n"
            "  上書きしてよいときだけ --overwrite を付けてください。残したいときは別の名前を指定してください。")


def write_text(path: str, text: str, overwrite: bool = False, encoding: str = "utf-8") -> None:
    """文字を書き出す。"-" なら標準出力。

    既にあるファイルは overwrite=True のときだけ置き換える。一時ファイルに書いてから入れ替えるので、
    途中で止まっても中途半端なファイルは残らない。
    """
    if path == "-":
        sys.stdout.write(text)
        sys.stdout.flush()
        return
    check_writable(path, overwrite)
    folder = os.path.dirname(os.path.abspath(path))
    try:
        os.makedirs(folder, exist_ok=True)
        if os.path.exists(path):
            mode = os.stat(path).st_mode & 0o777  # 置き換えるときは元の権限のまま
        else:
            umask = os.umask(0)
            os.umask(umask)
            mode = 0o666 & ~umask  # ふつうのファイルと同じ権限（多くは 0644）
        fd, tmp = tempfile.mkstemp(prefix=".tmp-", dir=folder)
        try:
            with os.fdopen(fd, "w", encoding=encoding, newline="") as fh:
                fh.write(text)
            os.chmod(tmp, mode)
            os.replace(tmp, path)
        except BaseException:
            if os.path.exists(tmp):
                os.remove(tmp)
            raise
    except OSError as exc:
        die(f"書き出せませんでした: {path}（{exc.strerror}）")


# ---------------------------------------------------------------- 日本語の項目名

# 議事録の JSON の項目名。英語の名前のほかに、references/minutes-json.md に書いた日本語の名前も読む
FIELD_NAMES = {
    "title": ("title", "会議名", "件名"),
    "date": ("date", "日付", "会議の日", "開催日"),
    "time": ("time", "時刻", "時間"),
    "place": ("place", "場所", "会場"),
    "participants": ("participants", "参加者", "出席者"),
    "absent": ("absent", "欠席者"),
    "recorder": ("recorder", "記録者", "書記"),
    "source": ("source", "元の資料", "出典"),
    "agenda": ("agenda", "議題"),
    "points": ("points", "要点"),
    "decisions": ("decisions", "決定事項"),
    "tasks": ("tasks", "宿題", "action_items"),
    "pending": ("pending", "保留事項"),
    "next_meeting": ("next_meeting", "次回予定", "次回"),
    "unclear": ("unclear", "要確認"),
    "text": ("text", "内容"),
    "topic": ("topic", "議題"),
    "note": ("note", "メモ", "備考"),
}


def get_field(data: object, name: str, default: object = None) -> object:
    """英語か日本語の項目名で値を取り出す（None と空は「無い」とみなし、次の名前を見る）。"""
    if not isinstance(data, dict):
        return default
    for key in FIELD_NAMES.get(name, (name,)):
        value = data.get(key)
        if value is not None and value != "" and value != []:
            return value
    return default


def has_field(data: object, name: str) -> bool:
    return isinstance(data, dict) and any(key in data for key in FIELD_NAMES.get(name, (name,)))
