#!/usr/bin/env python3
"""会議で言われた期限（「来週金曜」「12/5」「月末」「明日中」など）を、会議の日を基準に日付（YYYY-MM-DD）にする。

日付にできないもの・解釈が分かれるものは、日付を作らずに印（status）を付けて返す。元の言い方は必ず残す。

使い方:
  python3 normalize_deadline.py --base-date 2026-12-03 "来週金曜" "12/5(金)" "月末"
  python3 normalize_deadline.py --base-date 2026-12-03 --to text < 期限の一覧.txt   # 1行に1つ

status の意味:
  ok        日付が1つに決まった
  estimated 解釈して決めた（例: 今週中 → 金曜）。要確認
  past      会議の日より前の日付になった。要確認
  mismatch  日付と曜日が合わない（例: 12月5日(金) だが 5日は土曜）。要確認
  ambiguous 候補の日付が複数ある。要確認
  no_date   日付の指定が無い（至急・未定・次回まで など）。要確認
  unparsed  日付として読めない。要確認

週は月曜始まり。祝日は考えない。

終了コード: 0 = 処理できた（要確認のものがあっても 0） / 1 = 入力が読めない / 2 = 指定の誤り
"""
from __future__ import annotations

import calendar
import datetime as dt
import json
import os
import re
import sys
import unicodedata
from typing import Optional

sys.dont_write_bytecode = True  # プラグインのフォルダに __pycache__ を作らない
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import EXIT_OK, JpArgumentParser, iso_date, read_text, setup_stdio, warn, weekday_ja  # noqa: E402

LABELS = {
    "ok": "確定",
    "estimated": "推定",
    "past": "過去の日付",
    "mismatch": "曜日が合わない",
    "ambiguous": "候補が複数",
    "no_date": "日付なし",
    "unparsed": "読めない",
}
WEEKDAY_INDEX = {c: i for i, c in enumerate("月火水木金土日")}
_KANJI_DIGIT = {"〇": 0, "零": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}


class _NeedsBase(Exception):
    """会議の日付が無いと決められない。"""


class _Invalid(Exception):
    """存在しない日付。"""


def _kanji_number(run: str) -> str:
    total, current = 0, 0
    for ch in run:
        if ch in _KANJI_DIGIT:
            current = current * 10 + _KANJI_DIGIT[ch]
        elif ch == "十":
            total += (current or 1) * 10
            current = 0
        elif ch == "百":
            total += (current or 1) * 100
            current = 0
    return str(total + current)


def prepare(text: str) -> str:
    """全角を半角に、漢数字を数字にし、日本語の間の空白を消す。"""
    s = unicodedata.normalize("NFKC", text or "").strip().lower()
    s = s.replace("曜日", "曜").replace("一杯", "いっぱい").replace("一両日", "2日以内").replace("〆", "締")
    s = re.sub(r"[〇零一二三四五六七八九十百]+", lambda m: _kanji_number(m.group(0)), s)
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"(?<=[^\x00-\x7f]) | (?=[^\x00-\x7f])", "", s)
    return s


# ---------------------------------------------------------------- 日付の計算

def _date(year: int, month: int, day: int, words: str) -> dt.date:
    try:
        return dt.date(year, month, day)
    except ValueError:
        raise _Invalid(f"存在しない日付です（{words}）")


def _need(base: Optional[dt.date]) -> dt.date:
    if base is None:
        raise _NeedsBase()
    return base


def _month_end(year: int, month: int) -> dt.date:
    return dt.date(year, month, calendar.monthrange(year, month)[1])


def _add_months(day: dt.date, months: int) -> dt.date:
    index = day.year * 12 + day.month - 1 + months
    year, month = divmod(index, 12)
    month += 1
    return dt.date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


_OPTIONS = {"past": False}  # normalize() の呼び出しの間だけ使う設定


def _infer_year(month: int, day: int, base: dt.date, words: str) -> tuple:
    """年の無い月日。期限なら、基準の日より30日以上前になるとき翌年とみなす。
    過去の日（--past、会議の日を今日から求めるとき）なら、基準の日より後にならない一番近い年にする。"""
    if not 1 <= month <= 12:
        raise _Invalid(f"存在しない日付です（{words}）")
    if _OPTIONS["past"]:
        for year in (base.year, base.year - 1):
            try:
                candidate = dt.date(year, month, day)
            except ValueError:
                continue
            if candidate <= base:
                return candidate, "年は基準の日から補いました" + ("（前の年）" if year != base.year else "")
        raise _Invalid(f"存在しない日付です（{words}）")
    for year in (base.year, base.year + 1):
        try:
            candidate = dt.date(year, month, day)
        except ValueError:
            continue
        if year == base.year and (base - candidate).days > 30:
            continue
        note = "年は会議の日から補いました" + ("（翌年）" if year != base.year else "")
        return candidate, note
    raise _Invalid(f"存在しない日付です（{words}）")


def _week_monday(base: dt.date, offset_weeks: int) -> dt.date:
    return base - dt.timedelta(days=base.weekday()) + dt.timedelta(weeks=offset_weeks)


_WEEK_OFFSET = {"先週": -1, "今週": 0, "来週": 1, "翌週": 1, "次週": 1, "再来週": 2}
_MONTH_OFFSET = {"今月": 0, "来月": 1, "翌月": 1, "再来月": 2}
_PART_DAY = {"上旬": 10, "初旬": 10, "初め": 10, "はじめ": 10, "頭": 10, "中旬": 20}


def _business_days(base: dt.date, n: int) -> dt.date:
    day = base
    while n > 0:
        day += dt.timedelta(days=1)
        if day.weekday() < 5:
            n -= 1
    return day


# ---------------------------------------------------------------- 読み取りの規則
# 各規則は (正規表現, 関数)。関数は (日付 or None, status, 説明, 種類) を返す。種類は date / time / nodate。
# 上にある規則ほど優先する。先に当てはまった部分は、後の規則では使わない。

_WD = r"(?:\s?\(([月火水木金土日])曜?\)|([月火水木金土日])曜)?"


def _with_weekday(day: dt.date, m: re.Match, groups: tuple, note: str = "") -> tuple:
    said = next((g for g in groups if g), None)
    if said and WEEKDAY_INDEX[said] != day.weekday():
        return day, "mismatch", f"{day.month}月{day.day}日は{weekday_ja(day)}曜ですが「{said}」と書かれています", "date"
    return day, "ok", note, "date"


def _r_wareki(m, base, nxt):
    era, year = m.group(1), m.group(2)
    n = 1 if year == "元" else int(year)
    start = 2018 if era in ("令和", "r") else 1988
    day = _date(start + n, int(m.group(3)), int(m.group(4)), m.group(0))
    return _with_weekday(day, m, (m.group(5), m.group(6)))


def _r_ymd(m, base, nxt):
    day = _date(int(m.group(1)), int(m.group(2)), int(m.group(3)), m.group(0))
    return _with_weekday(day, m, (m.group(4), m.group(5)))


def _r_md(m, base, nxt):
    base = _need(base)
    day, note = _infer_year(int(m.group(1)), int(m.group(2)), base, m.group(0))
    return _with_weekday(day, m, (m.group(3), m.group(4)), note)


_YEAR_WORD = {"今年": 0, "本年": 0, "来年": 1, "翌年": 1, "再来年": 2}


def _r_year_word_md(m, base, nxt):
    base = _need(base)
    day = _date(base.year + _YEAR_WORD[m.group(1)], int(m.group(2)), int(m.group(3)), m.group(0))
    return _with_weekday(day, m, (m.group(4), m.group(5)))


def _r_year_month_part(m, base, nxt):
    year, month, part = int(m.group(1)), int(m.group(2)), m.group(3) or ""
    if not 1 <= month <= 12:
        raise _Invalid(f"存在しない月です（{m.group(0)}）")
    return _month_part(year, month, part, m.group(0))


def _r_fiscal_year_number(m, base, nxt):
    return dt.date(int(m.group(1)) + 1, 3, 31), "estimated", f"4月始まりの年度として、{m.group(1)}年度末を3月31日と推定", "date"


def _r_year_number_end(m, base, nxt):
    year = int(m.group(1))
    if m.group(2) == "末":
        return dt.date(year, 12, 31), "estimated", f"「{m.group(0)}」を12月31日として推定（仕事納めの日の場合あり）", "date"
    return dt.date(year, 12, 31), "ok", "", "date"


def _nth_weekday(year: int, month: int, nth: Optional[int], weekday: int, words: str) -> dt.date:
    """その月の第 nth の曜日（nth が None なら最後のその曜日）。"""
    if nth is None:
        last = _month_end(year, month)
        return last - dt.timedelta(days=(last.weekday() - weekday) % 7)
    first = dt.date(year, month, 1)
    day = first + dt.timedelta(days=(weekday - first.weekday()) % 7 + 7 * (nth - 1))
    if not 1 <= nth <= 5 or day.month != month:
        raise _Invalid(f"{year}年{month}月に{words}はありません。どの月のことかを確かめてください")
    return day


def _r_nth_weekday(m, base, nxt):
    """「第2金曜」「最終金曜」「来月の第1月曜」「12月の最後の金曜」。"""
    year_text, month_word, month_text, nth_text, weekday = m.group(1), m.group(2), m.group(3), m.group(4), m.group(6)
    nth = int(nth_text) if nth_text else None
    target = WEEKDAY_INDEX[weekday]
    words = f"第{nth}{weekday}曜" if nth else f"最終{weekday}曜"  # 「12月の第5金曜」→ 第5金曜（説明の文に使う）
    if year_text and month_text:
        return _nth_weekday(int(year_text), int(month_text), nth, target, words), "ok", "", "date"
    base = _need(base)
    if month_word:
        first = _add_months(base.replace(day=1), _MONTH_OFFSET[month_word])
        return _nth_weekday(first.year, first.month, nth, target, words), "ok", "", "date"
    if month_text:
        month = int(month_text)
        if not 1 <= month <= 12:
            raise _Invalid(f"存在しない月です（{m.group(0)}）")
        year = _infer_year(month, calendar.monthrange(base.year, month)[1], base, m.group(0))[0].year
        return _nth_weekday(year, month, nth, target, words), "ok", "", "date"
    # 月が言われていない: 会議の月で、過ぎていれば次の月（--past のときは、先なら前の月）。
    # その月に第5の曜日などが無いときは、別の月へ黙って移さず、要確認にする
    first = base.replace(day=1)
    for _ in range(2):
        try:
            day = _nth_weekday(first.year, first.month, nth, target, words)
        except _Invalid:
            raise _Invalid(f"{first.year}年{first.month}月に{words}はありません。どの月のことかを確かめてください")
        if day <= base if _OPTIONS["past"] else day >= base:
            return day, "ok", "月は基準の日から補いました", "date"
        first = _add_months(first, -1 if _OPTIONS["past"] else 1)
    raise _Invalid(f"{words}を日付にできませんでした")


def _r_last_day(m, base, nxt):
    """「最終日」「今月の最終日」「12月の最後の日」→ その月の最後の日。"""
    year_text, month_word, month_text = m.group(1), m.group(2), m.group(3)
    if year_text and month_text:
        month = int(month_text)
        if not 1 <= month <= 12:
            raise _Invalid(f"存在しない月です（{m.group(0)}）")
        return _month_end(int(year_text), month), "ok", "", "date"
    base = _need(base)
    if month_word:
        first = _add_months(base.replace(day=1), _MONTH_OFFSET[month_word])
        return _month_end(first.year, first.month), "ok", "", "date"
    if month_text:
        month = int(month_text)
        if not 1 <= month <= 12:
            raise _Invalid(f"存在しない月です（{m.group(0)}）")
        year = _infer_year(month, calendar.monthrange(base.year, month)[1], base, m.group(0))[0].year
        return _month_end(year, month), "ok", "", "date"
    return _month_end(base.year, base.month), "ok", "今月の最終日", "date"


def _r_week_number(m, base, nxt):
    raise _Invalid(f"「{m.group(0)}」は週の数え方（1日を含む週から数えるか）で日付が変わるため、日付にしていません")


def _r_wareki_month_part(m, base, nxt):
    n = 1 if m.group(2) == "元" else int(m.group(2))
    year = (2018 if m.group(1) in ("令和", "r") else 1988) + n
    month = int(m.group(3))
    if not 1 <= month <= 12:
        raise _Invalid(f"存在しない月です（{m.group(0)}）")
    return _month_part(year, month, m.group(4) or "", m.group(0))


def _r_wareki_fiscal(m, base, nxt):
    n = 1 if m.group(2) == "元" else int(m.group(2))
    era = "令和" if m.group(1) in ("令和", "r") else "平成"
    fiscal = (2018 if era == "令和" else 1988) + n
    return (dt.date(fiscal + 1, 3, 31), "estimated",
            f"4月始まりの年度として、{era}{m.group(2)}年度（{fiscal}年度）の終わりを{fiscal + 1}年3月31日と推定", "date")


def _r_rel_month_day(m, base, nxt):
    base = _need(base)
    first = _add_months(base.replace(day=1), _MONTH_OFFSET[m.group(1)])
    day = _date(first.year, first.month, int(m.group(2)), m.group(0))
    return _with_weekday(day, m, (m.group(3), m.group(4)))


def _r_business(m, base, nxt):
    base = _need(base)
    return _business_days(base, int(m.group(1))), "estimated", "土日を除いて数えました（祝日は数えていません）", "date"


def _r_rel_days(m, base, nxt):
    base = _need(base)
    return base + dt.timedelta(days=int(m.group(1))), "ok", f"会議の日から{m.group(1)}日後", "date"


def _r_day_of_month(m, base, nxt):
    base = _need(base)
    day = int(m.group(1))
    if _OPTIONS["past"]:
        month_first = base.replace(day=1) if day <= base.day else _add_months(base.replace(day=1), -1)
    else:
        month_first = base.replace(day=1) if day >= base.day else _add_months(base.replace(day=1), 1)
    found = _date(month_first.year, month_first.month, day, m.group(0))
    return _with_weekday(found, m, (m.group(2), m.group(3)), "月は会議の日から補いました")


def _r_rel_hours(m, base, nxt):
    base = _need(base)
    hours = int(m.group(1))
    days = hours // 24
    when = "会議の当日" if days == 0 else f"{days}日後"
    return base + dt.timedelta(days=days), "estimated", f"「{hours}時間」を{when}として推定", "date"


def _r_rel_weeks(m, base, nxt):
    base = _need(base)
    return base + dt.timedelta(weeks=int(m.group(1))), "ok", f"会議の日から{m.group(1)}週間後", "date"


def _r_rel_months(m, base, nxt):
    base = _need(base)
    return _add_months(base, int(m.group(1))), "ok", f"会議の日から{m.group(1)}か月後", "date"


def _r_day_word(offset: int):
    def handler(m, base, nxt):
        base = _need(base)
        return base + dt.timedelta(days=offset), "ok", "", "date"
    return handler


def _r_week_weekday(m, base, nxt):
    base = _need(base)
    day = _week_monday(base, _WEEK_OFFSET[m.group(1)]) + dt.timedelta(days=WEEKDAY_INDEX[m.group(2)])
    return day, "ok", "週は月曜始まりで数えました", "date"


def _r_week_part(m, base, nxt):
    base = _need(base)
    word, part = m.group(1), m.group(2) or ""
    monday = _week_monday(base, _WEEK_OFFSET[word])
    if word == "今週" and part == "":
        return monday + dt.timedelta(days=4), "estimated", "「今週」を今週の金曜として推定", "date"
    if part in ("中", "内", "いっぱい"):
        return monday + dt.timedelta(days=4), "estimated", f"「{word}{part}」を{word}の金曜として推定", "date"
    if part == "末":
        return monday + dt.timedelta(days=4), "estimated", f"「{word}末」を金曜として推定（土日の場合あり）", "date"
    if part in ("頭", "初め", "はじめ", "早々"):
        return monday, "estimated", f"「{word}{part}」を{word}の月曜として推定", "date"
    if part == "前半":
        return monday + dt.timedelta(days=2), "estimated", f"「{word}前半」を水曜として推定", "date"
    if part == "後半":
        return monday + dt.timedelta(days=4), "estimated", f"「{word}後半」を金曜として推定", "date"
    return monday, "estimated", f"「{word}まで」を{word}の初め（月曜）として推定。{word}中の可能性あり", "date"


def _r_week_start(m, base, nxt):
    base = _need(base)
    return _week_monday(base, 1), "estimated", "「週明け」を来週の月曜として推定", "date"


def _r_weekday(m, base, nxt):
    base = _need(base)
    target = WEEKDAY_INDEX[m.group(1) or m.group(2)]
    if _OPTIONS["past"]:
        # 会議の日を今日から求めるとき: 今日より前の、いちばん近いその曜日
        back = (base.weekday() - target) % 7 or 7
        note = ("今日と同じ曜日なので先週として推定（今日の可能性あり）" if back == 7
                else "基準の日より前の、いちばん近いその曜日として推定")
        return base - dt.timedelta(days=back), "estimated", note, "date"
    ahead = (target - base.weekday()) % 7
    if ahead == 0:
        return base + dt.timedelta(days=7), "estimated", "会議と同じ曜日なので翌週として推定（当日の可能性あり）", "date"
    return base + dt.timedelta(days=ahead), "ok", "会議の日の後の、いちばん近いその曜日", "date"


def _month_part(year: int, month: int, part: str, label: str) -> tuple:
    if part in ("末", "末日", "中", "内", "いっぱい", ""):
        status = "estimated" if part == "" else "ok"
        note = f"「{label}」を月の最終日として推定" if part == "" else ""
        return _month_end(year, month), status, note, "date"
    if part == "下旬":
        return _month_end(year, month), "estimated", f"「{label}」を月の最終日として推定", "date"
    day = _PART_DAY[part]
    return dt.date(year, month, day), "estimated", f"「{label}」を{day}日として推定", "date"


def _r_rel_month_part(m, base, nxt):
    base = _need(base)
    first = _add_months(base.replace(day=1), _MONTH_OFFSET[m.group(1)])
    part = m.group(2) or ""
    if part == "" and m.group(1) == "今月":
        return _month_end(first.year, first.month), "estimated", "「今月」を今月の最終日として推定", "date"
    if part == "":
        return first, "estimated", f"「{m.group(1)}まで」を{m.group(1)}の初め（1日）として推定。{m.group(1)}中の可能性あり", "date"
    return _month_part(first.year, first.month, part, m.group(0))


def _r_month_number_part(m, base, nxt):
    year_word, month, part = m.group(1), int(m.group(2)), m.group(3) or ""
    if not 1 <= month <= 12:
        raise _Invalid(f"存在しない月です（{m.group(0)}）")
    base = _need(base)
    if year_word in ("来年", "翌年"):
        year = base.year + 1
    elif year_word == "再来年":
        year = base.year + 2
    elif year_word == "今年":
        year = base.year
    else:
        year = _infer_year(month, calendar.monthrange(base.year, month)[1], base, m.group(0))[0].year
    return _month_part(year, month, part, m.group(0))


def _r_month_end(m, base, nxt):
    base = _need(base)
    return _month_end(base.year, base.month), "ok", "今月の最終日", "date"


def _r_month_start(m, base, nxt):
    base = _need(base)
    first = _add_months(base.replace(day=1), 1)
    return first, "estimated", "「月初」を来月1日として推定", "date"


def _r_year_end(m, base, nxt):
    base = _need(base)
    if m.group(0).startswith("年末"):
        return dt.date(base.year, 12, 31), "estimated", "「年末」を12月31日として推定（仕事納めの日の場合あり）", "date"
    return dt.date(base.year, 12, 31), "ok", "", "date"


def _r_next_year_end(m, base, nxt):
    base = _need(base)
    return dt.date(base.year + 1, 12, 31), "ok", "", "date"


_FISCAL_OFFSET = {None: 0, "今": 0, "本": 0, "来": 1, "翌": 1, "再来": 2}


def _r_fiscal_end(m, base, nxt):
    """年度（4月始まり）。今年度・来年度・翌年度・再来年度・年度末。"""
    base = _need(base)
    current = base.year if base.month >= 4 else base.year - 1  # いまの年度（2026-12-03 なら 2026年度）
    fiscal = current + _FISCAL_OFFSET[m.group(1)]
    return dt.date(fiscal + 1, 3, 31), "estimated", f"4月始まりの年度として、{fiscal}年度の終わりを{fiscal + 1}年3月31日と推定", "date"


def _r_next_meeting(m, base, nxt):
    if nxt is not None:
        return nxt, "ok", "次回の会議の日", "date"
    return None, "no_date", "次回の会議の日付がわかれば決まります（--next-meeting で指定）", "nodate"


def _r_asap(m, base, nxt):
    return None, "no_date", "日付の指定なし（至急）", "nodate"


def _r_none(m, base, nxt):
    return None, "no_date", "期限なし・未定", "nodate"


def _r_time(m, base, nxt):
    ampm, hour = m.group(1), int(m.group(2))
    minute = 30 if m.group(4) else int(m.group(3) or 0)
    if ampm == "午後" and hour < 12:
        hour += 12
    if hour > 24 or minute > 59:
        return None, "unparsed", "", "skip"
    return f"{hour:02d}:{minute:02d}", "ok", "", "time"


def _r_clock(m, base, nxt):
    hour, minute = int(m.group(1)), int(m.group(2))
    if hour > 24 or minute > 59:
        return None, "unparsed", "", "skip"
    return f"{hour:02d}:{minute:02d}", "ok", "", "time"


def _r_noon(m, base, nxt):
    return "12:00", "ok", "", "time"


RULES = [
    (re.compile(r"(令和|r|平成|h)(元|\d{1,2})[年./-](\d{1,2})[月./-](\d{1,2})日?" + _WD), _r_wareki),
    (re.compile(r"(令和|r|平成|h)(元|\d{1,2})年度(?:末|内|中|いっぱい)?"), _r_wareki_fiscal),
    (re.compile(r"(令和|r|平成|h)(元|\d{1,2})年(\d{1,2})月の?(末日|末|中旬|上旬|初旬|下旬|中|内|いっぱい|初め|はじめ|頭)?(?![\d日])"), _r_wareki_month_part),
    (re.compile(r"(?:(\d{4})年)?(?:(今月|来月|翌月|再来月)|(?<!\d)(\d{1,2})月)?の?(?:第(\d)|(最終の?|最後の?))([月火水木金土日])曜"), _r_nth_weekday),
    (re.compile(r"(?:(\d{4})年)?(?:(今月|来月|翌月|再来月)|(?<!\d)(\d{1,2})月)?の?(?:最終日|最後の日)"), _r_last_day),
    (re.compile(r"(?:(?:今月|来月|翌月|再来月)|(?<!\d)\d{1,2}月)?の?第\d週目?の?(?:[月火水木金土日]曜)?"), _r_week_number),
    (re.compile(r"(?<!\d)(\d{4})[年/.-](\d{1,2})[月/.-](\d{1,2})日?" + _WD), _r_ymd),
    (re.compile(r"(再来年|来年|翌年|今年|本年)の?(\d{1,2})月(\d{1,2})日" + _WD), _r_year_word_md),
    (re.compile(r"(再来年|来年|翌年|今年|本年)の?(\d{1,2})/(\d{1,2})(?![\d/])日?" + _WD), _r_year_word_md),
    (re.compile(r"(?<!\d)(\d{4})年度(?:末|内|中|いっぱい)?"), _r_fiscal_year_number),
    (re.compile(r"(?<!\d)(\d{4})[年/.-](\d{1,2})月?の?(末日|末|中旬|上旬|初旬|下旬|中|内|いっぱい|初め|はじめ|頭)?(?![\d/.日])"), _r_year_month_part),
    (re.compile(r"(?<!\d)(\d{4})年(中|内|いっぱい|末)"), _r_year_number_end),
    (re.compile(r"(?<![\d/])(\d{1,2})月(\d{1,2})日" + _WD), _r_md),
    (re.compile(r"(?<![\d/.])(\d{1,2})/(\d{1,2})(?![\d/])日?" + _WD), _r_md),
    (re.compile(r"(今月|来月|翌月|再来月)の?(\d{1,2})日" + _WD), _r_rel_month_day),
    (re.compile(r"(\d{1,3})営業日"), _r_business),
    (re.compile(r"(?<!\d)(\d{1,3})日(?:後|以内|内|間|ほど|くらい|ぐらい|程度|で)"), _r_rel_days),
    (re.compile(r"(?<![\d月/第])(\d{1,2})日(?!間|目)" + _WD), _r_day_of_month),  # 「第1日目」は日付ではない
    (re.compile(r"(?<!\d)(\d{1,3})時間(?:後|以内|内|で)"), _r_rel_hours),
    (re.compile(r"(?<!\d)(\d{1,2})週間?(?:後|以内|内|で)"), _r_rel_weeks),
    (re.compile(r"(?<!\d)(\d{1,2})(?:か|ヶ|ケ|カ|ヵ|箇)月"), _r_rel_months),
    (re.compile(r"明明後日|明々後日|しあさって"), _r_day_word(3)),
    (re.compile(r"明後日|あさって"), _r_day_word(2)),
    (re.compile(r"明日|あした|あす|翌日"), _r_day_word(1)),
    (re.compile(r"今日|本日|きょう|即日|当日"), _r_day_word(0)),
    (re.compile(r"(?<!\d)(?:一|1)昨日|おととい"), _r_day_word(-2)),  # 漢数字は先に数字に直っている
    (re.compile(r"昨日|きのう"), _r_day_word(-1)),
    (re.compile(r"(再来週|先週|今週|来週|翌週|次週)の?([月火水木金土日])曜"), _r_week_weekday),
    (re.compile(r"(再来週|先週|今週|来週|翌週|次週)の?(中|内|いっぱい|末|頭|初め|はじめ|早々|前半|後半)?"), _r_week_part),
    (re.compile(r"週明け"), _r_week_start),
    (re.compile(r"\(([月火水木金土日])\)|([月火水木金土日])曜"), _r_weekday),
    (re.compile(r"(再来月|今月|来月|翌月)の?(末日|末|中旬|上旬|初旬|下旬|中|内|いっぱい|初め|はじめ|頭)?"), _r_rel_month_part),
    (re.compile(r"(来年|翌年|再来年|今年)?の?(?<!\d)(\d{1,2})月(?!\d)の?(末日|末|中旬|上旬|初旬|下旬|中|内|いっぱい|初め|はじめ|頭)?"), _r_month_number_part),
    (re.compile(r"月末|末日|月内|月中|月いっぱい"), _r_month_end),
    (re.compile(r"月初め?|月頭"), _r_month_start),
    (re.compile(r"(今|本|来|翌|再来)年度(?:内|末|中|いっぱい)?|()年度(?:内|末|中|いっぱい)"), _r_fiscal_end),
    (re.compile(r"来年(?:中|内|いっぱい|末)"), _r_next_year_end),
    (re.compile(r"年内|今年中|今年いっぱい|年末"), _r_year_end),
    (re.compile(r"次回|次の(?:会議|打ち?合わせ|ミーティング|定例)"), _r_next_meeting),
    (re.compile(r"大至急|至急|早急|今すぐ|すぐ|直ちに|ただちに|なるはや|なる早|asap|できるだけ早|できる限り早|なるべく早|早めに|早いうちに|急ぎ"), _r_asap),
    (re.compile(r"未定|期限なし|期限無し|特になし|特に無し|なし|無し|随時|適宜|いつでも|継続|tbd|未設定"), _r_none),
    (re.compile(r"(午前|午後)?(?<!\d)(\d{1,2})時(?!間)(?:(\d{1,2})分|(半))?"), _r_time),
    (re.compile(r"(?<![\d/:])(\d{1,2}):(\d{2})(?![\d:])"), _r_clock),
    (re.compile(r"正午"), _r_noon),
]

# 繰り返しの予定。1つの期限ではないので、日付が出ても「推定」にする
_RECURRING = re.compile(r"毎週|毎月|毎日|毎朝|毎晩|毎年|毎回|隔週|隔月|隔日|定期的|週\d回|月\d回|毎に"
                        r"|(?:[月火水木金土日]曜?|日|週|週間|月|年|回|\d)ごと|(?:日|週|週間|月|年|\d)(?:おき|置き)")
# 「1日おき」「2週おき」「3か月ごと」のような間隔だけの言い方。次の1回も決まらないので日付にしない
_INTERVAL = re.compile(r"\d+(?:日|週間?|か月|ヶ月|ケ月|カ月|ヵ月|箇月|月|年)(?:おき|置き|ごと|毎に?)")


def _overlaps(span: tuple, taken: list) -> bool:
    return any(span[0] < end and start < span[1] for start, end in taken)


def normalize(text: str, base: Optional[dt.date], next_meeting: Optional[dt.date] = None, past: bool = False) -> dict:
    """1つの期限の言い方を日付にする。戻り値は dict（input・date・weekday・time・status・label・needs_check・note・display）。

    past=True のときは、年の無い月日を基準の日より前の一番近い日にする（会議の日を今日から求めるとき）。
    """
    _OPTIONS["past"] = past
    try:
        return _normalize(text, base, next_meeting)
    finally:
        _OPTIONS["past"] = False


def _normalize(text, base, next_meeting) -> dict:
    original = text if text is not None else ""
    s = prepare(original)
    result = {"input": original, "date": None, "weekday": None, "time": None,
              "status": "unparsed", "label": "", "needs_check": True, "note": "", "display": ""}
    if not s:
        result.update(status="no_date", note="期限の記載なし")
        return _finish(result)

    taken: list = []
    dates, times, nodates, notes = [], [], [], []
    needs_base = False
    for pattern, handler in RULES:
        for m in pattern.finditer(s):
            if not m.group(0) or _overlaps(m.span(), taken):
                continue
            try:
                value, status, note, kind = handler(m, base, next_meeting)
            except _NeedsBase:
                needs_base = True
                taken.append(m.span())
                continue
            except _Invalid as exc:
                notes.append(str(exc))
                taken.append(m.span())
                continue
            if kind == "skip":
                continue
            taken.append(m.span())
            if kind == "date":
                dates.append((m.start(), value, status, note))
            elif kind == "time":
                times.append(value)
            else:
                nodates.append((status, note))

    if times:
        result["time"] = times[0]
    interval = _INTERVAL.search(s)
    if interval:
        result.update(status="no_date", time=None, note=f"繰り返しの予定（{interval.group(0)}）で、1つの期限ではありません")
        return _finish(result)
    recurring = _RECURRING.search(s)
    distinct = sorted({d[1] for d in dates})
    if len(distinct) > 1:
        listed = "、".join(f"{d.isoformat()}（{weekday_ja(d)}）" for d in distinct)
        result.update(status="ambiguous", note=f"候補の日付が複数あります: {listed}")
        return _finish(result)
    if distinct:
        # 同じ日付を指す言い方が複数あれば、いちばん強い印（mismatch > estimated > ok）を使う
        order = {"mismatch": 0, "estimated": 1, "ok": 2}
        _, day, status, note = sorted(dates, key=lambda d: order.get(d[2], 3))[0]
        extra = [n for _, n in nodates if "至急" in n]
        result.update(date=day.isoformat(), weekday=weekday_ja(day), status=status,
                      note="、".join(x for x in [note] + extra if x))
        if recurring:
            if result["status"] == "ok":
                result["status"] = "estimated"
            result["note"] = f"繰り返しの予定（{recurring.group(0)}）なので、次の1回を日付にしました" + (f"（{result['note']}）" if result["note"] else "")
        elif _OPTIONS["past"]:
            # 会議の日を今日から求めるとき: 前の日になるのが当たり前なので「過去の日付」にはしない。
            # 後の日になったら、会議の日としてはおかしいので推定にして確かめてもらう
            if base is not None and day > base:
                result["status"] = "mismatch" if result["status"] == "mismatch" else "estimated"
                result["note"] = "基準の日（今日）より後の日付です" + (f"（{result['note']}）" if result["note"] else "")
            else:
                result["note"] = result["note"] or "基準の日から求めました"
        elif base is not None and day < base and status in ("ok", "estimated"):
            result["status"] = "past"
            result["note"] = "会議の日より前の日付です" + (f"（{result['note']}）" if result["note"] else "")
        return _finish(result)
    if recurring:
        result.update(status="no_date", note=f"繰り返しの予定（{recurring.group(0)}）で、1つの期限ではありません")
        return _finish(result)
    if notes:
        result.update(status="unparsed", note="、".join(notes))
        return _finish(result)
    if needs_base:
        result.update(status="unparsed", note="会議の日付が分からないため日付にできません（--base-date で指定）")
        return _finish(result)
    if nodates:
        status, note = nodates[0]
        result.update(status=status, note=note)
        return _finish(result)
    result.update(status="unparsed", note="日付として読めませんでした。元の言い方のまま残します")
    return _finish(result)


def _finish(result: dict) -> dict:
    result["label"] = LABELS[result["status"]]
    result["needs_check"] = result["status"] != "ok"
    if result["date"]:
        result["display"] = f"{result['date']}（{result['weekday']}）" + (f" {result['time']}" if result["time"] else "")
    return result


def as_text(r: dict) -> str:
    shown = r["display"] or "（日付なし）"
    mark = "" if r["status"] == "ok" else f" [要確認: {r['label']}]"
    note = f" {r['note']}" if r["note"] else ""
    return f"{r['input']} → {shown}{mark}{note}"


def main(argv: Optional[list] = None) -> int:
    setup_stdio()
    ap = JpArgumentParser(description="会議で言われた期限を、会議の日を基準に日付にする")
    ap.add_argument("expressions", nargs="*", help="期限の言い方（無ければ標準入力から1行に1つ）")
    ap.add_argument("--base-date", type=iso_date, help="会議の日（例: 2026-12-03）。無いと、年のある日付しか日付にできない")
    ap.add_argument("--next-meeting", type=iso_date, help="次回の会議の日（「次回まで」を日付にする）")
    ap.add_argument("--input", help="期限を1行に1つ書いたファイル（- なら標準入力）")
    ap.add_argument("--past", action="store_true",
                    help="年の無い月日を、基準の日より前の一番近い日にする（会議の日を今日から求めるとき）")
    ap.add_argument("--to", choices=["jsonl", "text", "tsv"], default="jsonl", help="出力の形（既定: jsonl）")
    args = ap.parse_args(argv)

    items = list(args.expressions)
    if args.input or not items:
        text, _ = read_text(args.input or "-")
        items += [ln for ln in text.split("\n") if ln.strip()]
    if args.base_date is None:
        warn("会議の日（--base-date）が無いので、年まで書かれた日付だけを日付にします")
    results = [normalize(x, args.base_date, args.next_meeting, past=args.past) for x in items]
    for r in results:
        if args.to == "jsonl":
            print(json.dumps(r, ensure_ascii=False))
        elif args.to == "tsv":
            print("\t".join([r["input"], r["date"] or "", r["time"] or "", r["status"], r["note"]]))
        else:
            print(as_text(r))
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
