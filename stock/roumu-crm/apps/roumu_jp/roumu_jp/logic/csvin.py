"""顧問先から届く勤怠の CSV を読み、kintai.Shift の並びにする。標準ライブラリだけ。

文字コード（UTF-8・BOM付き・Shift_JIS・UTF-16・EUC-JP）と区切り（カンマ・タブ）を自動で見分ける。
列名は、よくある書き方を自動で見分ける。合わないときは列の対応を渡す。
"""
import csv
import datetime as _dt
import io
import re
import unicodedata

from .kintai import Shift

ALIASES = {
    "id": ["社員番号", "従業員番号", "従業員コード", "社員コード", "個人コード", "id"],
    "person": ["氏名", "名前", "社員名", "従業員名", "従業員", "スタッフ名"],
    "date": ["日付", "勤務日", "出勤日", "年月日", "日"],
    "start": ["出勤", "出勤時刻", "始業", "始業時刻", "開始", "開始時刻", "出社", "出社時刻", "打刻（出勤）"],
    "end": ["退勤", "退勤時刻", "終業", "終業時刻", "終了", "終了時刻", "退社", "退社時刻", "打刻（退勤）"],
    "break": ["休憩", "休憩時間", "休憩（分）", "休憩分"],
    "break_start": ["休憩開始", "休憩開始時刻", "休憩入"],
    "break_end": ["休憩終了", "休憩終了時刻", "休憩戻"],
}

LABELS = {"id": "社員番号", "person": "氏名", "date": "日付", "start": "出勤", "end": "退勤", "break": "休憩",
          "break_start": "休憩開始", "break_end": "休憩終了"}


class CsvError(ValueError):
    pass


# 1回に取り込める大きさの上限（大きすぎると分の計算でメモリと時間を使い切るため）
# 行数は、100人の顧問先の4か月分ほど。勤務の長さの合計の上限は kintai.MAX_TOTAL_MINUTES
MAX_BYTES = 10 * 1024 * 1024
MAX_ROWS = 10000


def check_size(n_bytes):
    if n_bytes > MAX_BYTES:
        raise CsvError("ファイルが大きすぎます（%.1f MB）。1回に取り込めるのは %d MB までです。月ごと・人ごとに分けてください。"
                       % (n_bytes / 1024 / 1024, MAX_BYTES // (1024 * 1024)))


def _norm(s):
    return "".join(unicodedata.normalize("NFKC", s or "").split()).casefold()


def decode(data):
    if data.startswith(b"\xef\xbb\xbf"):
        return data[3:].decode("utf-8")
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return data.decode("utf-16")
    for codec in ("utf-8", "cp932", "euc_jp"):
        try:
            return data.decode(codec)
        except UnicodeDecodeError:
            continue
    raise CsvError("文字コードを見分けられませんでした。CSV（UTF-8）で保存し直してください。")


def read_rows(data):
    check_size(len(data) if isinstance(data, bytes) else len(data.encode("utf-8")))
    text = decode(data) if isinstance(data, bytes) else data
    if not text.strip():
        raise CsvError("ファイルが空です。")
    first = text.split("\n", 1)[0]
    delim = "\t" if first.count("\t") > first.count(",") else ","
    rows = []
    for row in csv.reader(io.StringIO(text, newline=""), delimiter=delim):
        rows.append(row)
        if len(rows) > MAX_ROWS + 1:  # 見出しの1行を除いて数える
            raise CsvError("行が多すぎます。1回に取り込めるのは %d 行までです。月ごと・人ごとに分けてください。" % MAX_ROWS)
    return rows


def find_columns(header, mapping=None):
    """列の位置 {役割: 番号}。mapping は {役割: 列名} で、自動の見分けより優先する。"""
    names = [_norm(h) for h in header]
    cols = {}
    for role, alias in ALIASES.items():
        wanted = [mapping[role]] if mapping and mapping.get(role) else alias
        for w in wanted:
            if _norm(w) in names:
                cols[role] = names.index(_norm(w))
                break
    if mapping:
        for role, name in mapping.items():
            if name and role not in cols:
                raise CsvError("列「%s」（%s）が見つかりません。ファイルにある列: %s" % (name, LABELS.get(role, role), "、".join(header)))
    missing = [LABELS[r] for r in ("date", "start", "end") if r not in cols]
    if "person" not in cols and "id" not in cols:
        missing.insert(0, "氏名か社員番号")
    if missing:
        raise CsvError("必要な列が見つかりません: %s。ファイルにある列: %s" % ("、".join(missing), "、".join(header)))
    return cols


_DATE_FULL = re.compile(r"^(\d{4})[/\-.年](\d{1,2})[/\-.月](\d{1,2})日?$")
_DATE_MD = re.compile(r"^(\d{1,2})[/\-.月](\d{1,2})日?$")


def _date(s, y, m, d):
    try:
        return _dt.date(int(y), int(m), int(d))
    except ValueError:
        raise CsvError("日付「%s」はありえない日です（月や日を確かめてください）" % s) from None


def parse_date(s, year=None):
    t = unicodedata.normalize("NFKC", s or "").strip()
    t = re.sub(r"[(（].*?[)）]$", "", t).strip()
    if not t:
        return None
    m = _DATE_FULL.match(t)
    if m:
        return _date(s, m[1], m[2], m[3])
    if re.fullmatch(r"\d{8}", t):
        return _date(s, t[:4], t[4:6], t[6:])
    m = _DATE_MD.match(t)
    if m:
        if not year:
            raise CsvError("日付「%s」に年がありません。何年の記録かを指定してください。" % s)
        return _date(s, year, m[1], m[2])
    raise CsvError("日付「%s」が読めません（例: 2026/12/01）" % s)


def parse_time(s):
    """「9:00」「09:00:00」「25:30」「9時30分」「0930」を 0時からの分に。空は None。"""
    t = unicodedata.normalize("NFKC", s or "").strip()
    if t in ("", "-", "--", "ー", "―"):
        return None
    m = re.fullmatch(r"(\d{1,2}):(\d{2})(?::\d{2})?", t) or re.fullmatch(r"(\d{1,2})時(?:(\d{1,2})分)?", t)
    if not m and re.fullmatch(r"\d{3,4}", t):
        m = re.fullmatch(r"(\d{1,2})(\d{2})", t)
    if not m:
        raise CsvError("時刻「%s」が読めません（例: 9:00、25:30）" % s)
    h, mi = int(m[1]), int(m[2] or 0)
    if mi >= 60 or h > 47:
        raise CsvError("時刻「%s」がおかしいです" % s)
    return h * 60 + mi


def parse_minutes(s):
    """休憩「60」「1:00」「1時間」「1.5」（時間）を分に。空は 0。"""
    t = unicodedata.normalize("NFKC", s or "").strip()
    if t in ("", "-"):
        return 0
    if re.fullmatch(r"\d+", t):
        return int(t)
    m = re.fullmatch(r"(\d+):(\d{2})", t)
    if m:
        return int(m[1]) * 60 + int(m[2])
    m = re.fullmatch(r"(\d+)時間(?:(\d+)分)?", t)
    if m:
        return int(m[1]) * 60 + int(m[2] or 0)
    m = re.fullmatch(r"(\d+)分", t)
    if m:
        return int(m[1])
    m = re.fullmatch(r"(\d+)\.(\d+)", t)
    if m:
        return round(float(t) * 60)
    raise CsvError("休憩「%s」が読めません（例: 60、1:00）" % s)


def to_shifts(data, mapping=None, year=None):
    """CSV（バイト列か文字）から (shifts, errors, meta) を返す。読めない行は errors に入れ、止めない。

    meta["error_rows"]: 読めない行の [(行, 社員か None, 日付か None)]。どの人・どの月の勤怠が欠けたかを示すため。
    """
    rows = read_rows(data)
    header = rows[0]
    cols = find_columns(header, mapping)
    shifts, errors, error_rows = [], [], []

    def get(row, role):
        i = cols.get(role)
        return row[i] if i is not None and i < len(row) else ""

    for n, row in enumerate(rows[1:], start=2):
        if not any(c.strip() for c in row):
            continue
        pid = get(row, "id").strip()
        name = " ".join(unicodedata.normalize("NFKC", get(row, "person")).split())
        person = pid or name
        d = None
        try:
            d = parse_date(get(row, "date"), year)
            if d is None:
                raise CsvError("日付が空です")
            if not person:
                raise CsvError("氏名（社員番号）が空です")
            s = Shift(person=person, work_date=d, start=parse_time(get(row, "start")), end=parse_time(get(row, "end")),
                      break_minutes=parse_minutes(get(row, "break")), row=n)
            if "break_start" in cols and "break_end" in cols:
                bs, be = parse_time(get(row, "break_start")), parse_time(get(row, "break_end"))
                if bs is not None and be is not None:
                    s.break_start, s.break_end = bs, be
            if s.end is not None and s.start is not None and s.end >= 24 * 60:
                # 25:30 のような書き方はそのまま（始業日から数えた分）
                pass
            shifts.append(s)
        except CsvError as e:
            errors.append((n, str(e)))
            error_rows.append((n, person or None, d))
    return shifts, errors, {"person_name": "person" in cols, "error_rows": error_rows}


_PLAIN_NUMBER = re.compile(r"[+-]?\d+(\.\d+)?")


def safe_cell(value):
    """Excel・スプレッドシートで式として動く値の頭に ' を付ける（CSV の数式注入の対策）。

    対象: 先頭がタブ・改行（CR・LF）の値と、最初の空白でない文字が = + - @ の値。
    空白には全角の空白も含む。全角の「＝＋－＠」も日本語の Excel では式になるので、NFKC でそろえてから見る。
    ただの数（-100、+5 など。前後に空白があっても）はそのまま残す。
    名簿の整理（roster-cleaner）・議事録メーカー（minutes-maker）と同じ決まり。
    このアプリが書き出す CSV は、すべて write_csv を通してこの決まりをかける。
    根拠: https://owasp.org/www-community/attacks/CSV_Injection
    """
    if not isinstance(value, str) or not value:
        return value
    if value[0] in "\t\r\n":
        return "'" + value
    body = value.lstrip()
    if not body:
        return value
    head = unicodedata.normalize("NFKC", body[0])
    if head in ("=", "@"):
        return "'" + value
    if head in ("+", "-", "\u2212") and not _PLAIN_NUMBER.fullmatch(
            unicodedata.normalize("NFKC", body).strip().replace("\u2212", "-")):
        return "'" + value
    return value


def write_csv(rows):
    """BOM 付き UTF-8 の CSV（Excel で文字化けしない）のバイト列。"""
    buf = io.StringIO()
    csv.writer(buf, lineterminator="\r\n").writerows([[safe_cell(v) for v in r] for r in rows])
    return ("﻿" + buf.getvalue()).encode("utf-8")
