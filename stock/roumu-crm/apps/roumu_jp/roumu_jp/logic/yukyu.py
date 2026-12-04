"""年次有給休暇の付与日数と、年5日の取得義務。標準ライブラリだけ。

根拠:
- 付与日数（比例付与を含む）: 厚生労働省 https://www.mhlw.go.jp/new-info/kobetu/roudou/gyousei/dl/140811-3.pdf
- 年5日の取得義務: 厚生労働省 https://www.mhlw.go.jp/content/000463186.pdf

雇い入れから6か月、その後1年ごとに付与する（全労働日の8割以上の出勤が条件。出勤率はここでは確かめない）。
"""
import datetime as _dt
import math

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

    日数が無いとき（時間が30時間以上の人を除く）は決められない（MissingDays）。推定はしない。
    """
    days_per_week = days_per_week or None  # 空（0）は「無い」
    hours_per_week = hours_per_week or None
    if hours_per_week is not None and hours_per_week >= 30:
        return 5
    if days_per_week is None:
        raise MissingDays("週の所定日数が空です" if hours_per_week is None else "週30時間未満で、週の所定日数が空です")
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


def periods(grant_list):
    """付与の並びから、直近の期間と1つ前の期間 ((付与日, 日数, 期間の終わり) か None) を返す。"""
    def one(g):
        return (g[0], g[1], add_months(g[0], 12) - _dt.timedelta(days=1))
    cur = one(grant_list[-1]) if grant_list else None
    prev = one(grant_list[-2]) if len(grant_list) >= 2 else None
    return cur, prev


def clip_to_period(apps, start, end, count_days=None, estimated=None):
    """承認済みの休暇 [(始まり, 終わり, 日数)] のうち、期間 start〜end に入る部分だけを返す。

    期間（付与日〜次の付与日の前日）をまたぐ休暇は、count_days(始まり, 終わり) で期間の中の日数を数える
    （休日を除く数え方を渡す）。渡さないか数えられないときは暦の日数の割合で、0.5日単位で切り捨てる。
    暦の割合は休日の位置によって多くも少なくもなるため、estimated（リスト）を渡すと推定した休暇 (始まり, 終わり) を足す。
    推定を含む結果で年5日の達成を決めてはいけない（呼ぶ側で「要確認」にする）。
    """
    out = []
    for f, t, days in apps:
        days = float(days or 0)
        lo, hi = max(f, start), min(t, end)
        if lo > hi:
            continue
        if (lo, hi) == (f, t):
            out.append((f, t, days))
            continue
        n = count_days(lo, hi) if count_days else None
        if n is None:
            n = math.floor(days * ((hi - lo).days + 1) / ((t - f).days + 1) * 2) / 2
            if estimated is not None:
                estimated.append((f, t))
        out.append((lo, hi, min(max(float(n), 0), days)))
    return out


def split_taken(apps, as_of, count_days=None, estimated=None):
    """承認済みの休暇 [(始まり, 終わり, 日数)] を、基準日までに取った日数と、基準日より後の予定の日数に分ける。

    基準日をまたぐ休暇は、count_days(始まり, 基準日) で基準日までの日数を数える（休日を除く数え方を渡す）。
    渡さないか数えられないときは暦の日数の割合で分け、0.5日単位で切り捨てる。休日の位置によっては多く見積もることもあるため、
    estimated（リスト）を渡すと推定した休暇 (始まり, 終わり) を足す（呼ぶ側で「要確認」にする）。
    """
    taken = planned = 0
    for start, end, days in apps:
        days = float(days or 0)
        if end <= as_of:
            taken += days
        elif start > as_of:
            planned += days
        else:
            part = count_days(start, as_of) if count_days else None
            if part is not None:
                part = float(part)
            else:
                part = math.floor(days * ((as_of - start).days + 1) / ((end - start).days + 1) * 2) / 2
                if estimated is not None:
                    estimated.append((start, end))
            part = min(max(part, 0), days)
            taken += part
            planned += days - part
    return _clean(taken), _clean(planned)


# 過去の期間をさかのぼって確かめる年数（年次有給休暇管理簿の保存期間は5年。経過措置で当分は3年）
PAST_YEARS = 5


def past_periods(grant_list, today, years=PAST_YEARS):
    """直近より前の付与のうち、期間の終わりが today の years 年前より後のもの [(付与日, 日数, 期間の終わり)]（新しい順）。"""
    since = add_months(today, -12 * years)
    out = []
    for g in reversed(grant_list[:-1]):
        end = add_months(g[0], 12) - _dt.timedelta(days=1)
        if end < since:
            break
        out.append((g[0], g[1], end))
    return out


def past_summary(items, today):
    """過去の期間の年5日を1つの文にまとめる。items: [(付与日, 付与日数, 取得日数, 推定あり)]（新しい順。先頭が1つ前の期間）。

    未達の期間と、休日を除いて数えられない休暇があって決められない期間を出す。どちらも無ければ空。
    """
    parts = []
    for k, (gd, granted, taken, estimated) in enumerate(items):
        name = "前の期間" if k == 0 else "%s付与の期間" % gd.isoformat()
        status, _, _ = five_day_check(gd, granted, taken, today)
        if status == "対象外":
            continue
        if estimated and status != "達成":
            parts.append("%s 要確認（休日を除いて数えられない休暇あり。推定%s日／5日）" % (name, _num(taken)))
        elif estimated:
            parts.append("%s 要確認（休日を除いて数えられない休暇あり。推定では達成）" % name)
        elif status.startswith("未達"):
            parts.append("%s 未達（%s日／5日）" % (name, _num(taken)))
    return "／".join(parts)


def previous_status(grant_date, granted_days, taken_days, today):
    """1つ前の期間の年5日。期限が過ぎて未達なら「前の期間 未達（N日／5日）」、ほかは空。"""
    status, _, _ = five_day_check(grant_date, granted_days, taken_days, today)
    if status.startswith("未達"):
        return "前の期間 未達（%s日／5日）" % _num(taken_days)
    return ""


def _clean(x):
    return int(x) if float(x).is_integer() else x


def _num(x):
    return str(int(x)) if float(x).is_integer() else str(x)
