"""手続きの提出期限。標準ライブラリだけ。

期限の日が土日・祝日・年末年始（12/29〜1/3）なら、次の平日にする。
日数の数え方の解釈が分かれるものは、早い方の日にする（遅れないため）。

根拠:
- 雇用保険の資格取得届（雇用した月の翌月10日）: https://jsite.mhlw.go.jp/kanagawa-hellowork/list/hw-kawasaki_00087.html
- 雇用保険の資格喪失届（被保険者でなくなった日の翌日から10日以内）: https://jsite.mhlw.go.jp/hyogo-roudoukyoku/roudoukyoku/_105009/juugyouinnnootetuduki.html
- 健康保険・厚生年金の資格取得届（事実発生から5日以内）: https://www.nenkin.go.jp/service/kounen/tekiyo/hihokensha1/20150422.html
- 算定基礎届（7月10日、土日祝は翌平日）: https://www.nenkin.go.jp/tokusetsu/santei.html
"""
import datetime as _dt
from dataclasses import dataclass

from .holidays import next_business_day

D = _dt.timedelta


@dataclass(frozen=True)
class Kind:
    name: str
    event: str  # 発生日として入れるもの
    rule: str  # 画面に出す期限の決まり


KINDS = [
    Kind("雇用保険 資格取得届", "雇い入れた日", "雇い入れた月の翌月10日"),
    Kind("雇用保険 資格喪失届", "離職日（最後に働いた日）", "被保険者でなくなった日の翌日から10日以内"),
    Kind("雇用保険 離職証明書", "離職日（最後に働いた日）", "資格喪失届と一緒に出す"),
    Kind("健康保険・厚生年金 資格取得届", "雇い入れた日", "事実発生から5日以内"),
    Kind("健康保険・厚生年金 資格喪失届", "退職日（最後に働いた日）", "資格を失った日（退職日の翌日）から5日以内"),
    Kind("健康保険・厚生年金 賞与支払届", "賞与を払った日", "支払日から5日以内"),
    Kind("健康保険・厚生年金 算定基礎届", "その年のどの日でもよい", "7月10日"),
    Kind("健康保険・厚生年金 月額変更届", "固定的賃金が変わって4か月目の初日", "速やかに（期限の日は決まっていない）"),
    Kind("労働保険 年度更新", "その年のどの日でもよい", "6月1日から7月10日まで"),
    Kind("36協定届", "協定の有効期間の始まる日", "有効期間の始まる日の前日まで"),
    Kind("その他", "", "期限を手で入れる"),
]

NAMES = [k.name for k in KINDS]


def _next_month_day(d, day):
    nm = (d.replace(day=1) + D(days=32)).replace(day=1)
    return nm.replace(day=day)


def raw_deadline(kind, event_date):
    """休日で動かす前の期限。期限が決まっていないものは None。"""
    if kind == "雇用保険 資格取得届":
        return _next_month_day(event_date, 10)
    if kind in ("雇用保険 資格喪失届", "雇用保険 離職証明書"):
        # 被保険者でなくなった日 = 離職日の翌日。その翌日から数えて10日目（早い方の解釈）
        return event_date + D(days=10)
    if kind == "健康保険・厚生年金 資格取得届":
        return event_date + D(days=4)
    if kind == "健康保険・厚生年金 資格喪失届":
        return event_date + D(days=1) + D(days=4)
    if kind == "健康保険・厚生年金 賞与支払届":
        return event_date + D(days=4)
    if kind in ("健康保険・厚生年金 算定基礎届", "労働保険 年度更新"):
        return _dt.date(event_date.year, 7, 10)
    if kind == "36協定届":
        return event_date - D(days=1)
    return None


def deadline(kind, event_date):
    """提出期限。土日・祝日・年末年始なら次の平日。36協定届は前の平日（始まる前に届くように）。"""
    if kind not in NAMES:
        raise ValueError("手続きの種類がわかりません: %s" % kind)
    if event_date is None:
        return None
    d = raw_deadline(kind, event_date)
    if d is None:
        return None
    if kind == "36協定届":
        from .holidays import is_business_day
        while not is_business_day(d):
            d -= D(days=1)
        return d
    return next_business_day(d)


def rule_of(kind):
    for k in KINDS:
        if k.name == kind:
            return k
    raise ValueError(kind)


def status_of(due, today, done):
    """一覧に出す状態: 完了・期限切れ・今日まで・あと N 日・期限なし。"""
    if done:
        return "完了"
    if due is None:
        return "期限なし"
    left = (due - today).days
    if left < 0:
        return "期限切れ（%d日過ぎ）" % -left
    if left == 0:
        return "今日まで"
    return "あと%d日" % left
