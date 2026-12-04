"""年次有給休暇の付与日数と、年5日の取得義務。標準ライブラリだけ。

根拠:
- 付与日数（比例付与を含む）: 厚生労働省 https://www.mhlw.go.jp/new-info/kobetu/roudou/gyousei/dl/140811-3.pdf
- 年5日の取得義務: 厚生労働省 https://www.mhlw.go.jp/content/000463186.pdf

雇い入れから6か月、その後1年ごとに付与する（全労働日の8割以上の出勤が条件。出勤率はここでは確かめない）。
"""
import datetime as _dt

# 勤続年数 0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5以上
TABLE = {
    5: (10, 11, 12, 14, 16, 18, 20),  # 週30時間以上、または週5日以上（年217日以上）
    4: (7, 8, 9, 10, 12, 13, 15),
    3: (5, 6, 6, 8, 9, 10, 11),
    2: (3, 4, 4, 5, 6, 6, 7),
    1: (1, 2, 2, 2, 3, 3, 3),
}


def add_months(d, n):
    y, m = divmod(d.month - 1 + n, 12)
    y += d.year
    m += 1
    for day in (d.day, 30, 29, 28):
        try:
            return _dt.date(y, m, day)
        except ValueError:
            continue
    raise ValueError(d)


class MissingDays(ValueError):
    """週の所定日数が無く、付与日数を決められない。"""


def week_days_class(days_per_week=None, hours_per_week=None):
    """表の行（5・4・3・2・1）。週30時間以上なら日数にかかわらず通常（5）。

    日数も時間も無いときは通常（5）とみなす。時間が30時間未満で日数が無いときは決められない（MissingDays）。
    """
    days_per_week = days_per_week or None  # 空（0）は「無い」
    hours_per_week = hours_per_week or None
    if hours_per_week is not None and hours_per_week >= 30:
        return 5
    if days_per_week is None:
        if hours_per_week is not None:
            raise MissingDays("週30時間未満で、週の所定日数が空です")
        return 5
    if days_per_week >= 5:
        return 5
    return max(1, int(days_per_week))


def grants(hire_date, until, days_per_week=None, hours_per_week=None):
    """hire_date から until までの付与 [(付与日, 日数)]。"""
    cls = week_days_class(days_per_week, hours_per_week)
    out = []
    i = 0
    while True:
        d = add_months(hire_date, 6 + 12 * i)
        if d > until:
            break
        out.append((d, TABLE[cls][min(i, 6)]))
        i += 1
    return out


def five_day_check(grant_date, granted_days, taken_days, today):
    """年10日以上を付与した人は、付与日から1年以内に5日取らせる。

    返り値: (状態, 残りの日数, 期限)。状態は「対象外」「達成」「未達（期限切れ）」「あと N 日」。
    """
    deadline = add_months(grant_date, 12) - _dt.timedelta(days=1)
    if granted_days < 10:
        return "対象外", 0, deadline
    remain = max(0, 5 - taken_days)
    if remain == 0:
        return "達成", 0, deadline
    if today > deadline:
        return "未達（期限切れ）", remain, deadline
    return "あと%s日" % _num(remain), remain, deadline


def _num(x):
    return str(int(x)) if float(x).is_integer() else str(x)
