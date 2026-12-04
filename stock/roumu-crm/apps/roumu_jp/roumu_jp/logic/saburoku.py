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
from dataclasses import dataclass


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
    month: str
    message: str


def check(months, agreement=None, warn_ratio=0.8, prior=()):
    """months: [(月のラベル, 時間外の分, 法定休日労働の分)] を古い順に（協定の1年の分）。

    prior: その前の月（最大5か月、古い順）。2〜6か月平均は年をまたいで数えるため（結果には出さない）。
    違反と、上限の warn_ratio 以上に近づいた注意を返す。
    """
    a = agreement or Agreement()
    out = []
    over45 = 0
    total_ot = 0
    year_over = False
    prior = list(prior)[-5:]
    allm = prior + list(months)
    for j, (label, ot, hol) in enumerate(months):
        i = j + len(prior)
        both = ot + hol
        total_ot += ot
        if both >= 100 * 60:
            out.append(Finding("違反", label, "時間外＋休日労働が月100時間以上（%s）" % _h(both)))
        elif both >= 100 * 60 * warn_ratio:
            out.append(Finding("注意", label, "時間外＋休日労働が月100時間に近い（%s）" % _h(both)))
        for n in range(2, 7):
            if i + 1 >= n:
                window = allm[i + 1 - n:i + 1]
                avg = sum(o + h for _, o, h in window) / n
                if avg > 80 * 60:
                    out.append(Finding("違反", label, "時間外＋休日労働の%dか月平均が80時間を超える（%s）" % (n, _h(round(avg)))))
                    break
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
    return out


def _h(minutes):
    return "%d:%02d" % divmod(int(minutes), 60)
