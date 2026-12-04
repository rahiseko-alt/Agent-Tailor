"""勤怠の計算（Frappe に頼らない、標準ライブラリだけ）。

1回の勤務（出勤〜退勤、休憩）を分の単位に分け、1分ずつ次のどれかに振り分ける。

- 所定内（regular）: 所定労働時間まで
- 法定内残業（inside）: 所定労働時間を超え、1日8時間まで
- 時間外・日（daily_ot）: 1日8時間を超えた分
- 時間外・週（weekly_ot）: 1週の法定労働時間（40時間。特例は44時間）を超えた分。日の時間外にした分と法定休日の分は数えない
- 法定休日（holiday）: 法定休日の暦日（0時〜24時）に働いた分。時間外とは別に数える

深夜（22時〜5時）は、上と重ねて数える（深夜の割増は時間外・休日の割増に上乗せされるため）。
月60時間超は、時間外（日と週）を勤務日の順に足し、60時間を超えた分。法定休日の分は含めない。

根拠:
- 割増の区分: https://jsite.mhlw.go.jp/nagasaki-roudoukyoku/content/contents/no10-25031701.pdf
- 月60時間の算定から法定休日を除く: https://jsite.mhlw.go.jp/ishikawa-roudoukyoku/content/contents/001108829.pdf
- 日をまたぐ勤務は始業日の1日の勤務として扱う（昭和63年1月1日 基発第1号）。ただし法定休日の暦日にかかった分は休日労働
"""
import datetime as _dt
from dataclasses import dataclass, field

NIGHT_START = 22 * 60
NIGHT_END = 5 * 60
DAY = 1440

WEEKDAYS_JA = "月火水木金土日"


class KintaiError(ValueError):
    pass


@dataclass
class Rules:
    """顧問先ごとに変わる決まり。初期値は法律の原則。"""

    prescribed_minutes: int = 480  # 所定労働時間（1日）
    weekly_limit_minutes: int = 2400  # 週の法定労働時間（特例事業は 2640）
    legal_holiday_weekday: int | None = 6  # 法定休日の曜日（月=0〜日=6）。None は決めていない
    week_start_weekday: int = 6  # 週の始まり（就業規則に無ければ日曜）
    closing_day: int = 0  # 締め日。0 は末日
    monthly_ot_threshold: int = 3600  # 月60時間


@dataclass
class Shift:
    """1行の勤務。start・end は 0時からの分（end は 24時を超えてよい）。"""

    person: str
    work_date: _dt.date
    start: int | None
    end: int | None
    break_minutes: int = 0
    break_start: int | None = None
    break_end: int | None = None
    row: int = 0
    notes: list = field(default_factory=list)


@dataclass
class Result:
    person: str
    work_date: _dt.date
    row: int
    worked: int = 0
    regular: int = 0
    inside: int = 0
    daily_ot: int = 0
    weekly_ot: int = 0
    holiday: int = 0
    night: int = 0
    night_ot: int = 0
    night_holiday: int = 0
    over60: int = 0
    notes: list = field(default_factory=list)
    skipped: bool = False
    incomplete: bool = False  # 打刻漏れや読めない時刻で、この日の勤務を数えられなかった

    @property
    def overtime(self):
        return self.daily_ot + self.weekly_ot


def _abs(day, minute):
    return day.toordinal() * DAY + minute


def _is_night(m):
    t = m % DAY
    return t >= NIGHT_START or t < NIGHT_END


def week_start(d, rules):
    return d - _dt.timedelta(days=(d.weekday() - rules.week_start_weekday) % 7)


def period_of(d, rules):
    """締め日で区切った期間 (始まり, 終わり) を返す。"""
    if rules.closing_day == 0:
        first = d.replace(day=1)
        nxt = (first + _dt.timedelta(days=32)).replace(day=1)
        return first, nxt - _dt.timedelta(days=1)
    cd = rules.closing_day
    if d.day <= cd:
        end = d.replace(day=cd)
    else:
        nm = (d.replace(day=1) + _dt.timedelta(days=32)).replace(day=1)
        end = nm.replace(day=cd)
    pm = (end.replace(day=1) - _dt.timedelta(days=1)).replace(day=1)
    start = pm.replace(day=cd) + _dt.timedelta(days=1)
    return start, end


def _worked_minutes(s, res):
    """勤務の中で実際に働いた分（絶対の分）の並び。休憩を抜く。"""
    a = _abs(s.work_date, s.start)
    b = _abs(s.work_date, s.end)
    if b == a:
        raise KintaiError("出勤と退勤が同じ時刻です")
    if b < a:
        b += DAY
        res.notes.append("日をまたぐ勤務（始業日の勤務として集計）")
    if b - a > DAY:
        raise KintaiError("勤務が24時間を超えています")
    length = b - a
    breaks = set()
    if s.break_start is not None and s.break_end is not None:
        bs = _abs(s.work_date, s.break_start)
        be = _abs(s.work_date, s.break_end)
        while bs < a:
            bs += DAY
            be += DAY
        if be <= bs:
            be += DAY
        if bs < a or be > b:
            raise KintaiError("休憩の時刻が勤務の外にあります")
        breaks = set(range(bs, be))
    elif s.break_minutes:
        if s.break_minutes >= length:
            raise KintaiError("休憩が勤務時間以上です")
        noon = _abs(s.work_date, 12 * 60)
        at_noon = a <= noon and noon + s.break_minutes <= b
        bs = noon if at_noon else a + (length - s.break_minutes) // 2
        breaks = set(range(bs, bs + s.break_minutes))
        crosses = any(_is_night(m) for m in range(a, b)) or (a // DAY != (b - 1) // DAY)
        if crosses and not at_noon:
            res.notes.append("休憩の時刻が無いため、12時（または勤務の中ほど）に取ったとして深夜・休日を分けた")
    return [m for m in range(a, b) if m not in breaks]


def _break_check(worked, brk):
    """労働基準法34条: 6時間を超えたら45分、8時間を超えたら60分の休憩。"""
    if worked > 480 and brk < 60:
        return "休憩が足りない（8時間を超える勤務は60分以上）"
    if worked > 360 and brk < 45:
        return "休憩が足りない（6時間を超える勤務は45分以上）"
    return None


# 1回に計算する勤務の長さの合計の上限（分）。分ごとに区分を付けるため、これを超えると画面のボタンからの
# 集計がサーバーの待ち時間（約120秒）とメモリを超えるおそれがある。1万行×10時間ほど
MAX_TOTAL_MINUTES = 6_000_000


def total_minutes(shifts):
    """勤務の長さ（出勤から退勤まで）の合計。打刻漏れの行は数えない。退勤が出勤より前なら日をまたいだとみなす（勤務の計算と同じ）。"""
    total = 0
    for s in shifts:
        if s.start is not None and s.end is not None:
            d = s.end - s.start
            total += d + DAY if d < 0 else d
    return total


def calculate(shifts, rules=None):
    """勤務の並びを計算し、行ごとの Result の並びを返す（入力と同じ順）。"""
    rules = rules or Rules()
    total = total_minutes(shifts)
    if total > MAX_TOTAL_MINUTES:
        raise KintaiError("勤務の時間の合計が多すぎます（%d 時間）。1回に集計できるのは %d 時間までです。月ごと・人ごとに分けてください。"
                          % (total // 60, MAX_TOTAL_MINUTES // 60))
    results = []
    labeled = []  # (Result, [(minute, label)])
    seen = {}
    for s in shifts:
        res = Result(s.person, s.work_date, s.row, notes=list(s.notes))
        results.append(res)
        if s.start is None and s.end is None:
            res.skipped = True
            continue
        if s.start is None or s.end is None:
            res.notes.append("打刻漏れ（出勤か退勤が空）。集計に入れていません")
            res.skipped = res.incomplete = True
            continue
        key = (s.person, s.work_date, s.start, s.end)
        if key in seen:
            res.notes.append("%d行目と同じ勤務（重複）。集計に入れていません" % seen[key])
            res.skipped = True
            continue
        seen[key] = s.row
        try:
            mins = _worked_minutes(s, res)
        except KintaiError as e:
            res.notes.append("%s。集計に入れていません" % e)
            res.skipped = res.incomplete = True
            continue
        res.worked = len(mins)
        brk = (s.break_end - s.break_start) % DAY if s.break_start is not None and s.break_end is not None else s.break_minutes
        msg = _break_check(res.worked, brk)
        if msg:
            res.notes.append(msg)
        labeled.append((res, s, mins))

    by_person = {}
    for item in labeled:
        by_person.setdefault(item[0].person, []).append(item)

    for person, items in by_person.items():
        items.sort(key=lambda x: (x[2][0] if x[2] else 0))
        # 重なりの確認: 同じ人の勤務が重なったら、重なった分は先の勤務で数え、後の勤務からは抜く（二重に数えない）
        done = set()
        for k, (res, s, mins) in enumerate(items):
            both = [m for m in mins if m in done]
            if both:
                mins = [m for m in mins if m not in done]
                items[k] = (res, s, mins)
                res.worked = len(mins)
                res.notes.append("同じ人の別の勤務と時間が重なっています（重なった%s分は1回だけ数えた）" % len(both))
            done.update(mins)
        labels = {}
        # 1日の区分（始業日ごと）
        daily = {}
        for res, s, mins in items:
            c = daily.get(s.work_date, 0)
            lab = []
            for m in mins:
                d = _dt.date.fromordinal(m // DAY)
                if rules.legal_holiday_weekday is not None and d.weekday() == rules.legal_holiday_weekday:
                    lab.append([m, "holiday"])
                    continue
                if c < min(rules.prescribed_minutes, 480):
                    lab.append([m, "regular"])
                elif c < 480:
                    lab.append([m, "inside"])
                else:
                    lab.append([m, "daily_ot"])
                c += 1
            daily[s.work_date] = c
            labels[id(res)] = lab
            hol_days = {(_dt.date.fromordinal(m // DAY)) for m in mins}
            if rules.legal_holiday_weekday is not None and len(hol_days) > 1 and any(
                    d.weekday() == rules.legal_holiday_weekday for d in hol_days):
                res.notes.append("法定休日の0時をまたぐ勤務（休日の暦日の分だけを休日労働にした）")
        # 1週の区分
        weekly = {}
        for res, s, mins in items:
            wk = week_start(s.work_date, rules)
            w = weekly.get(wk, 0)
            for pair in labels[id(res)]:
                if pair[1] in ("regular", "inside"):
                    if w >= rules.weekly_limit_minutes:
                        pair[1] = "weekly_ot"
                    else:
                        w += 1
            weekly[wk] = w
        # 月60時間超
        monthly = {}
        for res, s, mins in items:
            p = period_of(s.work_date, rules)
            o = monthly.get(p, 0)
            for m, lab in labels[id(res)]:
                if lab in ("daily_ot", "weekly_ot"):
                    o += 1
                    if o > rules.monthly_ot_threshold:
                        res.over60 += 1
            monthly[p] = o
        for res, s, mins in items:
            for m, lab in labels[id(res)]:
                setattr(res, lab, getattr(res, lab) + 1)
                if _is_night(m):
                    res.night += 1
                    if lab in ("daily_ot", "weekly_ot"):
                        res.night_ot += 1
                    elif lab == "holiday":
                        res.night_holiday += 1
    _edge_weeks(results, rules)
    return results


def _edge_weeks(results, rules):
    """期間の端の週は、前後の記録が無いため週40時間の判定がこの期間の分だけになる。"""
    dates = [r.work_date for r in results if not r.skipped]
    if not dates:
        return
    lo, hi = min(dates), max(dates)
    first_week, last_week = week_start(lo, rules), week_start(hi, rules)
    partial = set()
    if first_week < lo:
        partial.add(first_week)
    if last_week + _dt.timedelta(days=6) > hi:
        partial.add(last_week)
    done = set()
    for r in results:
        if r.skipped:
            continue
        wk = week_start(r.work_date, rules)
        if wk in partial and (r.person, wk) not in done:
            done.add((r.person, wk))
            r.notes.append("この週は記録の期間の外にかかるため、週40時間の判定はこの期間の分だけ")


@dataclass
class Monthly:
    person: str
    period: tuple
    days: int = 0
    worked: int = 0
    regular: int = 0
    inside: int = 0
    overtime: int = 0
    over60: int = 0
    holiday: int = 0
    night: int = 0
    night_ot: int = 0
    night_holiday: int = 0
    notes: int = 0
    incomplete: int = 0  # 数えられなかった行（打刻漏れ・読めない行）の数。0 でなければこの月の合計は足りない


def monthly_summary(results, rules=None, unreadable=()):
    """人・期間ごとの合計。

    unreadable: CSV の読めない行の [(社員か None, 日付か None)]。社員がわからない行はすべての人に、
    日付がわからない行はその人のすべての期間に、欠けとして数える（どこが欠けたか決められないため）。
    """
    rules = rules or Rules()
    out = {}
    days = {}
    for r in results:
        if r.skipped and not r.notes:
            continue
        p = period_of(r.work_date, rules)
        m = out.setdefault((r.person, p), Monthly(r.person, p))
        if not r.skipped:
            days.setdefault((r.person, p), set()).add(r.work_date)
            m.worked += r.worked
            m.regular += r.regular
            m.inside += r.inside
            m.overtime += r.overtime
            m.over60 += r.over60
            m.holiday += r.holiday
            m.night += r.night
            m.night_ot += r.night_ot
            m.night_holiday += r.night_holiday
        m.notes += len(r.notes)
        if r.incomplete:
            m.incomplete += 1
    for person, d in unreadable:
        if person is not None and d is not None:
            p = period_of(d, rules)
            out.setdefault((person, p), Monthly(person, p)).incomplete += 1
            continue
        for (pp, _), m in out.items():
            if person is None or pp == person:
                m.incomplete += 1
    for k, m in out.items():
        m.days = len(days.get(k, ()))
    return sorted(out.values(), key=lambda m: (m.period, m.person))


def fmt(minutes, style="hm"):
    """分を「7:30」か「7.50」に。"""
    if style == "decimal":
        from decimal import Decimal, ROUND_HALF_UP
        return str((Decimal(minutes) / 60).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    return "%d:%02d" % divmod(minutes, 60)
