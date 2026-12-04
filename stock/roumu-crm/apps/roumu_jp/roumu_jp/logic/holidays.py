"""日本の祝日（内閣府「国民の祝日」の CSV を同梱）。

出典: https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv （2020年以降を写した。更新は README の手順で）
"""
import csv
import datetime as _dt
import os

_PATH = os.path.join(os.path.dirname(__file__), "holidays.csv")
_CACHE = None


def all_holidays():
    global _CACHE
    if _CACHE is None:
        out = {}
        with open(_PATH, encoding="utf-8", newline="") as f:
            r = csv.reader(f)
            next(r, None)
            for row in r:
                if len(row) < 2:
                    continue
                y, m, d = (int(x) for x in row[0].split("/"))
                out[_dt.date(y, m, d)] = row[1]
        _CACHE = out
    return _CACHE


def is_holiday(d):
    return d in all_holidays()


def last_covered_year():
    return max(all_holidays()).year


def is_business_day(d):
    return d.weekday() < 5 and not is_holiday(d) and not _year_end(d)


def _year_end(d):
    # 年末年始（12/29〜1/3）は役所が閉まる
    return (d.month == 12 and d.day >= 29) or (d.month == 1 and d.day <= 3)


def next_business_day(d):
    while not is_business_day(d):
        d += _dt.timedelta(days=1)
    return d
