"""議事録メーカーのスクリプトが共通で使う部品（Python 標準ライブラリだけ）。

- 文字コードの自動判定つきの読み込み（UTF-8・BOM付き・UTF-16・Shift_JIS・EUC-JP）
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
from typing import NoReturn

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
    kana = sum(1 for c in non_ascii if "｡" <= c <= "ﾟ")
    return kana / len(non_ascii)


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
    try:
        return data.decode("utf-8"), "UTF-8"
    except UnicodeDecodeError:
        pass
    if len(data) >= 4:
        even_nul = data[0::2].count(0)
        odd_nul = data[1::2].count(0)
        half = len(data) / 2
        for nul, codec in ((odd_nul, "utf-16-le"), (even_nul, "utf-16-be")):
            if nul > half * 0.3:
                try:
                    return data.decode(codec), "UTF-16"
                except UnicodeDecodeError:
                    pass
    try:
        text = data.decode("cp932")
        if _halfwidth_kana_ratio(text) > 0.3:
            try:
                return data.decode("euc_jp"), "EUC-JP"
            except UnicodeDecodeError:
                pass
        return text, "Shift_JIS（cp932）"
    except UnicodeDecodeError:
        pass
    try:
        return data.decode("euc_jp"), "EUC-JP"
    except UnicodeDecodeError:
        pass
    return data.decode("utf-8", errors="replace"), "UTF-8（読めない文字を「�」に置き換え）"


def read_bytes(path: str) -> bytes:
    """ファイル（"-" なら標準入力）をバイト列で読む。読めなければ日本語で止まる。"""
    if path == "-":
        return sys.stdin.buffer.read()
    if not os.path.exists(path):
        die(f"ファイルが見つかりません: {path}")
    if os.path.isdir(path):
        die(f"フォルダではなくファイルを指定してください: {path}")
    try:
        with open(path, "rb") as fh:
            return fh.read()
    except OSError as exc:
        die(f"ファイルを開けません: {path}（{exc.strerror}）")


def normalize_newlines(text: str) -> str:
    """CRLF・CR を LF にそろえ、BOM の文字を取り除く。"""
    return text.replace("\r\n", "\n").replace("\r", "\n").replace("﻿", "")


def read_text(path: str, encoding: str = "auto") -> tuple[str, str]:
    data = read_bytes(path)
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
        fd, tmp = tempfile.mkstemp(prefix=".tmp-", dir=folder)
        try:
            with os.fdopen(fd, "w", encoding=encoding, newline="") as fh:
                fh.write(text)
            os.replace(tmp, path)
        except BaseException:
            if os.path.exists(tmp):
                os.remove(tmp)
            raise
    except OSError as exc:
        die(f"書き出せませんでした: {path}（{exc.strerror}）")
