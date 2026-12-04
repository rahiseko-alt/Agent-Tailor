"""36協定（時間外労働の上限）のチェック。標準ライブラリだけ。

根拠: 厚生労働省「時間外労働の上限規制 わかりやすい解説」 https://www.mhlw.go.jp/content/000463185.pdf

- 原則: 時間外は月45時間・年360時間まで（1年単位の変形労働時間制で3か月を超える期間なら月42時間・年320時間）
- 特別条項がある場合:
  - 時間外は年720時間以内
  - 時間外＋休日労働は、月100時間未満
  - 時間外＋休日労働は、2〜6か月のどの平均も80時間以内
  - 時間外が月45時間を超えられるのは年6か月まで
- 「月100時間未満」と「2〜6か月平均80時間以内」は、特別条項の有無にかかわらず守る（労働基準法36条6項）
"""
from dataclasses import dataclass, replace


@dataclass
class Agreement:
    monthly_limit: int = 45 * 60
    yearly_limit: int = 360 * 60
    special: bool = False  # 特別条項の有無
    special_yearly_limit: int = 720 * 60
    special_times: int = 6
    special_monthly_limit: int = 0  # 特別条項で決めた月の上限（時間外＋休日労働ではなく時間外）。0 は決めていない


@dataclass
class Finding:
    level: str  # "違反" か "注意"
    month: str | None  # None は月によらない（協定の設定など）
    message: str


# 法律の上限（協定でこれより長く決めても無効。1年単位の変形労働時間制の 42・320 時間には対応していない）
LAW_MONTHLY = 45 * 60
LAW_YEARLY = 360 * 60
LAW_SPECIAL_YEARLY = 720 * 60
LAW_SPECIAL_TIMES = 6
LAW_SPECIAL_MONTHLY = 100 * 60  # 時間外＋休日労働で月100時間未満。時間外だけの上限もこれより短くなければならない
SETTING_MESSAGE = "協定の設定が法律の上限を超えています"


def clamp(a):
    """協定の設定を法律の上限までに抑える。返り値: (抑えた Agreement, 知らせる文の並び)。"""
    a = replace(a)
    msgs = []

    def over(label, value, law, shown):
        msgs.append("%s: %s が %s → 法律の上限 %s で確かめます" % (SETTING_MESSAGE, label, value, shown))
        return law

    if a.monthly_limit > LAW_MONTHLY:
        a.monthly_limit = over("時間外の上限（月）", _h(a.monthly_limit), LAW_MONTHLY, _h(LAW_MONTHLY))
    if a.yearly_limit > LAW_YEARLY:
        a.yearly_limit = over("時間外の上限（年）", _h(a.yearly_limit), LAW_YEARLY, _h(LAW_YEARLY))
    if a.special:
        if a.special_yearly_limit > LAW_SPECIAL_YEARLY:
            a.special_yearly_limit = over("特別条項の年の上限", _h(a.special_yearly_limit), LAW_SPECIAL_YEARLY,
                                          _h(LAW_SPECIAL_YEARLY))
        if a.special_times > LAW_SPECIAL_TIMES:
            a.special_times = over("月の上限を超えられる回数", "年%d回" % a.special_times, LAW_SPECIAL_TIMES,
                                   "年%d回" % LAW_SPECIAL_TIMES)
        if a.special_monthly_limit >= LAW_SPECIAL_MONTHLY:
            a.special_monthly_limit = over("特別条項の月の上限", _h(a.special_monthly_limit), 0, "月100時間未満")
    return a, msgs


def _ym(d):
    return d.year * 12 + d.month - 1


def _ym_label(k):
    return "%d年%d月" % (k // 12, k % 12 + 1)


def check(months, agreement=None, warn_ratio=0.8, prior=()):
    """months: [(月のラベル, 時間外の分, 法定休日労働の分[, 期間の終わりの日付[, 欠け]]])] を古い順に（協定の1年の分）。

    prior: その前の月（古い順）。2〜6か月平均は年をまたいで数えるため（結果には出さない）。
    期間の終わりの日付があれば、2〜6か月平均を暦の月で数え、データの無い月があればその平均は「注意」にする
    （最初のデータの月より前は数えない）。日付が無ければ、並んだ月を続いた月として数える。
    協定の設定が法律の上限を超えていれば、法律の上限で確かめ、月によらない「注意」（month=None）を出す。
    欠け（打刻漏れ・読めない行の数）のある月は実際の時間がわからないため、その月を含む2〜6か月平均と、
    年の累計・月の上限を超えた回数が違反にならなかったときは「注意」（確かめきれない）を出す。
    違反と、上限の warn_ratio 以上に近づいた注意を返す。
    """
    a, msgs = clamp(agreement or Agreement())
    out = [Finding("注意", None, m) for m in msgs]
    over45 = 0
    total_ot = 0
    year_over = False
    months = [tuple(m) for m in months]
    prior = [tuple(m) for m in prior]
    allm = prior + months
    dated = bool(allm) and all(len(m) > 3 and m[3] for m in allm)
    inc = lambda m: len(m) > 4 and bool(m[4])  # noqa: E731
    if dated:
        by_ym = {_ym(m[3]): m[1] + m[2] for m in allm}
        inc_ym = {_ym(m[3]) for m in allm if inc(m)}
        first = min(by_ym)
    else:
        prior = prior[-5:]
        allm = prior + months
    for j, m in enumerate(months):
        label, ot, hol = m[0], m[1], m[2]
        i = j + len(prior)
        both = ot + hol
        total_ot += ot
        if both >= 100 * 60:
            out.append(Finding("違反", label, "時間外＋休日労働が月100時間以上（%s）" % _h(both)))
        elif both >= 100 * 60 * warn_ratio:
            out.append(Finding("注意", label, "時間外＋休日労働が月100時間に近い（%s）" % _h(both)))
        gaps, unsure = set(), set()
        for n in range(2, 7):
            if dated:
                end = _ym(m[3])
                window = range(end - n + 1, end + 1)
                if window[0] < first:
                    break
                missing = [k for k in window if k not in by_ym]
                partial = [_ym_label(k) for k in window if k in inc_ym]
                total = sum(by_ym.get(k, 0) for k in window)
            else:
                if i + 1 < n:
                    break
                missing = []
                partial = [x[0] for x in allm[i + 1 - n:i + 1] if inc(x)]
                total = sum(x[1] + x[2] for x in allm[i + 1 - n:i + 1])
            avg = total / n
            if avg > 80 * 60:
                out.append(Finding("違反", label, "時間外＋休日労働の%dか月平均が80時間を超える（%s%s）" % (
                    n, _h(round(avg)), "。データの無い月を0時間として" if missing else "")))
                gaps, unsure = set(), set()
                break
            gaps.update(missing)
            unsure.update(partial)
        if gaps:
            out.append(Finding("注意", label, "データの無い月があるため平均を確かめられません（%s）。2〜6か月平均80時間以内は、その月の勤怠も取り込んで確かめてください"
                               % "、".join(_ym_label(k) for k in sorted(gaps))))
        if unsure:
            out.append(Finding("注意", label, "勤怠に欠けのある月（%s）を含むため、2〜6か月平均80時間以内を確かめきれません。その月の勤怠を直して取り込み直してください"
                               % "、".join(sorted(unsure))))
        if ot > a.monthly_limit:
            over45 += 1
            if not a.special:
                out.append(Finding("違反", label, "時間外が協定の月の上限（%s）を超える（%s）。特別条項がありません" % (_h(a.monthly_limit), _h(ot))))
            elif a.special_monthly_limit and ot > a.special_monthly_limit:
                out.append(Finding("違反", label, "時間外が特別条項の月の上限（%s）を超える（%s）" % (_h(a.special_monthly_limit), _h(ot))))
            elif over45 > a.special_times:
                out.append(Finding("違反", label, "時間外が月の上限を超えたのが年%d回を超えた（%d回目）" % (a.special_times, over45)))
            else:
                out.append(Finding("注意", label, "特別条項で月の上限を超えた（%d回目／年%d回まで）" % (over45, a.special_times)))
        elif ot >= a.monthly_limit * warn_ratio:
            out.append(Finding("注意", label, "時間外が協定の月の上限に近い（%s／%s）" % (_h(ot), _h(a.monthly_limit))))
        limit = a.special_yearly_limit if a.special else a.yearly_limit
        if total_ot > limit and not year_over:
            year_over = True
            out.append(Finding("違反", label, "時間外の累計が年の上限（%s）を超える（%s）" % (_h(limit), _h(total_ot))))
    partial_months = [m[0] if not dated else _ym_label(_ym(m[3])) for m in months if inc(m)]
    if months and partial_months and (not year_over or (a.special and over45 <= a.special_times)):
        what = "年の累計" if not year_over else ""
        if a.special and over45 <= a.special_times:
            what += ("・" if what else "") + "月の上限を超えた回数（年%d回まで）" % a.special_times
        out.append(Finding("注意", months[-1][0], "勤怠に欠けのある月（%s）があるため、%sは実際より少ないかもしれません"
                           % ("、".join(partial_months), what)))
    return out


def _h(minutes):
    return "%d:%02d" % divmod(int(minutes), 60)
