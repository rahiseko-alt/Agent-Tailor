"""請求書・領収書の記録（JSON）を検査し、集計し、CSV にする核の処理。

Python 3.8 以上の標準ライブラリだけで動く（入れるものは無い）。金額はすべて Decimal で扱う。
画面への表示は呼び出し側（invoice_tally.py）が行う。

決まりの出どころ:
- 登録番号の検査用の数字: 国税庁「法人番号の構成」 https://www.houjin-bangou.nta.go.jp/documents/houjinbangounokousei.pdf
  （算式: 9 − (Σ Pn×Qn を 9 で割った余り)。Pn は最下位から n 桁目の数字、Qn は n が奇数なら 1、偶数なら 2）
- 消費税額の端数処理は、1枚の書類につき税率ごとに1回。切り上げ・切り捨て・四捨五入は任意:
  国税庁 インボイス Q&A 問57 https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/pdf/qa/57.pdf
"""
from __future__ import annotations

import csv
import errno
import json
import os
import re
import secrets
import shutil
import tempfile
import unicodedata
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_DOWN, ROUND_HALF_UP, ROUND_UP, Decimal, localcontext
from itertools import combinations, product
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple, Union

# 書類に書いてあるのに読めない値の印。記録（JSON）にも CSV にもこの文字のまま入れる。
UNREADABLE = "【要確認】"

# 問題の重さ
ERROR = "誤り"      # 計算や番号が合わない
CHECK = "要確認"    # 読めない・書かれていない・重複の疑いなど、人が見て決めること
NOTE = "メモ"       # 計算で補った値など。検査結果は変えない

RESULT_OK = "OK"

# 記録（JSON）に書いてよい項目。キーは英字、説明は日本語
FIELDS: "OrderedDict[str, str]" = OrderedDict([
    ("source_file", "元のファイル名"),
    ("doc_type", "書類の種類（請求書・領収書・レシート・その他）"),
    ("vendor_name", "取引先名（書いてあるとおり）"),
    ("registration_number", "登録番号（T と 13桁）"),
    ("issue_date", "発行日"),
    ("invoice_number", "請求書番号"),
    ("due_date", "支払期限"),
    ("price_basis", "税率ごとの金額が税抜か税込か（税抜・税込）"),
    ("rate10_amount", "10%対象の金額"),
    ("rate10_tax", "10%の消費税額"),
    ("rate8_amount", "8%（軽減）対象の金額"),
    ("rate8_tax", "8%（軽減）の消費税額"),
    ("non_taxable_amount", "消費税の対象外・非課税の金額"),
    ("total", "合計（税込）"),
    ("withholding_tax", "源泉徴収税額"),
    ("amount_due", "差引支払額"),
    ("notes", "メモ"),
])
MONEY_FIELDS = ("rate10_amount", "rate10_tax", "rate8_amount", "rate8_tax",
                "non_taxable_amount", "total", "withholding_tax", "amount_due")

# 一覧の CSV の列（この順で固定）
CSV_COLUMNS = [
    "ファイル名", "書類の種類", "取引先名", "登録番号", "発行日", "請求書番号", "支払期限", "金額の表示",
    "10%対象（税抜）", "10%消費税", "8%対象（軽減・税抜）", "8%消費税（軽減）", "対象外・非課税",
    "合計（税込）", "源泉徴収税額", "差引支払額", "検査結果", "集計に入れたか", "確認メモ",
]
INCLUDED, EXCLUDED, INCOMPLETE, HELD = "入れた", "外した", "金額不足", "保留"
# 集計の CSV の列
SUMMARY_COLUMNS_MONTH = ["月"]
SUMMARY_COLUMNS_VENDOR = ["取引先名", "登録番号"]
SUMMARY_VALUE_COLUMNS = [
    "件数", "10%対象（税抜）", "10%消費税", "8%対象（軽減・税抜）", "8%消費税（軽減）",
    "対象外・非課税", "合計（税込）", "源泉徴収税額", "うち要確認の件数", "うち要確認の合計（税込）",
    "保留の件数", "保留の合計（税込）", "金額不足の件数",
]
SUM_KEYS = ("net10", "tax10", "net8", "tax8", "non_taxable", "total", "withholding")

BASIS_EXCLUDED = "税抜"
BASIS_INCLUDED = "税込"
BASIS_WORDS = {"税抜": BASIS_EXCLUDED, "税抜き": BASIS_EXCLUDED, "外税": BASIS_EXCLUDED, "税別": BASIS_EXCLUDED,
               "税込": BASIS_INCLUDED, "税込み": BASIS_INCLUDED, "内税": BASIS_INCLUDED}

# (記録のキーの頭, 税率, 表示名)
RATES = (("rate10", Decimal(10), "10%"), ("rate8", Decimal(8), "8%（軽減）"))
ROUNDINGS = (("切り捨て", ROUND_DOWN), ("四捨五入", ROUND_HALF_UP), ("切り上げ", ROUND_UP))

# 1回に読む量の上限（読み違いや指定の誤りで、とても大きなものを読み込まないため）。
# 上げるときは、命令に --max-records <件数> や --max-file-mb <MB> を付ける。
DEFAULT_MAX_RECORDS = 1000
DEFAULT_MAX_FILE_MB = 5

LOOKUP_URL = "https://www.invoice-kohyo.nta.go.jp/regno-search/detail?selRegNo={digits}"


class InputError(Exception):
    """記録（JSON）そのものが読めないときの誤り。1件も処理せずに止める。"""


class ValueParseError(ValueError):
    """金額や日付として読めない値。"""


@dataclass
class Issue:
    level: str
    message: str
    kind: str = ""   # "duplicate"（重複の印）と "names"（取引先名の違い）は、報告では組ごとに1回だけ出す


@dataclass(eq=False)
class Record:
    origin: str                      # どの JSON の何件目か（報告用）
    source_file: str
    doc_type: str
    vendor_name: Union[str, None]    # None は記載なし。UNREADABLE は読めない
    registration_text: str           # CSV に出す登録番号
    registration_digits: Optional[str]  # 検査に通った13桁（通らなければ None）
    issue_date: Optional[date]
    issue_date_text: str
    invoice_number: str
    due_date_text: str
    basis: str                       # 税抜・税込・空（決められない）
    nums: Dict[str, Optional[Decimal]]
    money_text: Dict[str, str]       # 記録に書かれた金額（読めないときは UNREADABLE）
    unknown: set                     # 読めないために決められない数値のキー（CSV では【要確認】）
    complete: bool                   # 集計に入れられるか（金額がすべてそろい、税抜と税込が決まっている）
    notes: str = ""                  # 記録の notes（書類について気づいたこと）
    excluded: bool = False           # 利用者の指定で集計から外したか
    confirmed: bool = False          # 利用者が確かめて、集計に入れると決めたか（--confirm）
    issues: List[Issue] = field(default_factory=list)

    @property
    def hold_reasons(self) -> List[str]:
        """金額の列に入れずに保留にする理由（【誤り】・決まっていない重複の候補）。利用者が確かめたものは無し。"""
        if self.confirmed:
            return []
        reasons = []
        if any(i.level == ERROR for i in self.issues):
            reasons.append("誤り")
        if any(i.kind == "duplicate" and i.level == CHECK for i in self.issues):
            reasons.append("重複の候補")
        return reasons

    @property
    def tally_status(self) -> str:
        """集計に入れたか: 入れた・外した（利用者の指定）・金額不足（読めない・決められない金額がある）・
        保留（【誤り】か、決まっていない重複の候補。利用者が確かめるまで金額の列に入れない）。"""
        if self.excluded:
            return EXCLUDED
        if not self.complete:
            return INCOMPLETE
        return HELD if self.hold_reasons else INCLUDED

    @property
    def result(self) -> str:
        levels = {i.level for i in self.issues}
        if ERROR in levels:
            return ERROR
        if CHECK in levels:
            return CHECK
        return RESULT_OK

    @property
    def vendor_key(self) -> Optional[str]:
        if not self.vendor_name or self.vendor_name == UNREADABLE:
            return None
        return vendor_key(self.vendor_name)

    @property
    def display_name(self) -> str:
        if self.vendor_name is None:
            return "（取引先名なし）"
        if self.vendor_name == UNREADABLE:
            return "（取引先名が読めない）"
        return self.vendor_name


# ---------------------------------------------------------------- 文字の整え


def nfkc(text: str) -> str:
    """全角の英数字・記号を半角にそろえる（㈱ は (株) になる）。"""
    return unicodedata.normalize("NFKC", text)


def is_unreadable(value) -> bool:
    return isinstance(value, str) and "要確認" in nfkc(value)


# ---------------------------------------------------------------- 登録番号


def registration_check_digit(base12: str) -> int:
    """12桁の基礎番号から、先頭に付く検査用の数字（1〜9）を計算する（国税庁の算式）。"""
    if not re.fullmatch(r"\d{12}", base12):
        raise ValueError("基礎番号は12桁の数字です")
    total = sum(int(d) * (1 if n % 2 == 1 else 2)
                for n, d in enumerate(reversed(base12), start=1))
    return 9 - total % 9


def normalize_registration(value: str) -> str:
    """全角・小文字・空白・ハイフンを取り除いて「T + 数字」の形にそろえる。"""
    text = nfkc(str(value)).upper()
    return re.sub(r"[\s\-‐‑‒–—―ーｰ]", "", text)


def check_registration(value) -> Tuple[str, Optional[str], List[Issue]]:
    """登録番号を調べる。(CSV に出す形, 検査に通った13桁 か None, 問題) を返す。

    形（T と 13桁）と検査用の数字だけを調べる。登録されているか（取り消されていないか）は
    国税庁の公表サイトでしか確かめられない。
    """
    text = normalize_registration(value)
    issues: List[Issue] = []
    if re.fullmatch(r"\d{13}", text):
        digits = text
        issues.append(Issue(CHECK, f"登録番号の先頭に T がありません（{value}）。"
                                   "法人番号だけが書かれている可能性があります"))
        shown = "T" + digits
    elif re.fullmatch(r"T\d{13}", text):
        digits = text[1:]
        shown = text
    else:
        return str(value), None, [Issue(ERROR, f"登録番号の形が違います（{value}）。"
                                               "T と 13桁の数字のはずです")]
    expected = registration_check_digit(digits[1:])
    if int(digits[0]) != expected:
        issues.append(Issue(ERROR, f"登録番号 {shown} の検査用の数字（先頭の {digits[0]}）が、"
                                   f"残りの12桁から計算した値（{expected}）と合いません。"
                                   "読み違いか、書類の書き間違いの疑いがあります"))
        return shown, None, issues
    return shown, digits, issues


def lookup_url(digits: str) -> str:
    """国税庁の公表サイトで、その番号の登録状況を見るページ。"""
    return LOOKUP_URL.format(digits=digits)


# ---------------------------------------------------------------- 金額と日付


_CURRENCY_WORDS = ("(税込)", "(税抜)", "税込", "税抜", "JPY", "¥", "\\", "円")
_TRAILING_DASHES = "-−‐‑‒–—―ーｰ"   # 「￥55,000-」のように末尾に付ける書き方
# 先頭にあればマイナスとみなす印（△ ▲ と、ハイフン・マイナス記号・各種のダッシュ）
_MINUS_MARKS = "△▲-−‐‑‒–—―"


_DIGITS = "0123456789"


def _leading_sign_message(text: str, value) -> str:
    """数字の前にある、金額として扱えない印の知らせ（カンマの誤りと取り違えないように、印の名前を出す）。"""
    first = text[0]
    if first in _MINUS_MARKS:
        return f"マイナスの印が重なっています（{value}）。書類を見直してください"
    if first == "+":
        return f"先頭にプラスの印「+」があります（{value}）。金額に + は使えません。印を外して数字だけを書いてください"
    if first in "ーｰ":
        return (f"先頭に長音の印「ー」があります（{value}）。マイナスの意味か決められません。"
                "マイナスなら「-1,000」か「△1,000」と書いてください")
    return f"金額の先頭に「{first}」があります（{value}）。数字の前の文字を見直してください"


def _plain_amount(text: str, value) -> Decimal:
    """カンマを除いた数字（と小数点）を Decimal にする。円の金額として怪しい小数点は止める。"""
    if re.fullmatch(r"\d+(\.\d{3})+", text):
        raise ValueParseError(f"小数点のあとに3桁の数字がある金額です（{value}）。桁区切りの「,」を「.」と"
                              "読み違えた疑いがあります（1.000 は 1,000円 かもしれません）。書類を見直してください")
    match = re.fullmatch(r"(\d+)(?:\.(\d+))?", text)
    if not match:
        others = "".join(sorted({c for c in text if c not in _DIGITS + ",."}))
        detail = f"。数字と「,」「.」のほかに「{others}」があります" if others else ""
        raise ValueParseError(f"金額として読めません（{value}）{detail}")
    whole, fraction = match.groups()
    if fraction is not None and fraction not in ("0", "00"):
        if set(fraction) == {"0"}:
            raise ValueParseError(f"小数点のあとの 0 が多すぎる金額です（{value}）。書類を見直してください")
        raise ValueParseError(f"1円未満の端数がある金額です（{value}）")
    return Decimal(whole)


def parse_amount(value) -> Union[Decimal, None, str]:
    """金額を Decimal（円単位の整数）にする。

    None と空文字は「書かれていない」として None、【要確認】は UNREADABLE を返す。
    全角数字・カンマ・￥・円・末尾の「-」（例: ￥55,000-）を受け付ける。
    先頭の △ ▲ - − ‐ ‑ ‒ – — ― はマイナス。次の値は ValueParseError（記録では【要確認】になる）:
    カンマの位置が3桁ごとでない（1,2345）、小数点のあとに3桁（1.000。桁区切りの読み違いの疑い）、
    .0・.00 以外の小数、先頭の + ・長音の ー・かっこ書きの (1,000)（マイナスの意味か決められない）。
    """
    if value is None:
        return None
    if isinstance(value, bool):
        raise ValueParseError("金額に true / false は使えません")
    if isinstance(value, int):
        return Decimal(value)
    if isinstance(value, float):
        number = Decimal(repr(value))
    elif isinstance(value, str):
        text = re.sub(r"\s", "", nfkc(value))
        if is_unreadable(text):
            return UNREADABLE
        if text == "":
            return None
        for word in _CURRENCY_WORDS:
            text = text.replace(word, "")
        text = text.rstrip(_TRAILING_DASHES)
        if text.startswith("(") and text.endswith(")"):
            raise ValueParseError(f"かっこで囲まれた金額です（{value}）。マイナスの意味か決められません。"
                                  "書類の注記などでマイナスと分かるときは「-1,000」か「△1,000」と書いてください")
        negative = bool(text) and text[0] in _MINUS_MARKS
        if negative:
            text = text[1:]
        if text and text[0] not in _DIGITS:
            raise ValueParseError(_leading_sign_message(text, value))
        if "," in text and re.fullmatch(r"[\d,.]+", text):
            if not re.fullmatch(r"\d{1,3}(,\d{3})+(\.\d+)?", text):
                raise ValueParseError(f"桁区切りのカンマの位置がおかしい金額です（{value}）")
            text = text.replace(",", "")
        number = _plain_amount(text, value)   # ほかの文字がまざっていれば、その文字を挙げて止める
        if negative:
            number = -number
        return number
    else:
        raise ValueParseError(f"金額として読めません（{value!r}）")
    if number != number.to_integral_value():
        raise ValueParseError(f"1円未満の端数がある金額です（{value}）")
    return number.quantize(Decimal(1))


_ERAS = {"令和": 2018, "R": 2018, "平成": 1988, "H": 1988}


def parse_date(value) -> Union[date, None, str]:
    """日付を date にする。2026-11-05・2026/11/5・2026年11月5日・令和8年11月5日・R8.11.5 を受け付ける。"""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueParseError(f"日付として読めません（{value!r}）")
    text = re.sub(r"\s", "", nfkc(value)).upper()
    if is_unreadable(text):
        return UNREADABLE
    if text == "":
        return None
    match = re.fullmatch(r"(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?", text)
    if match:
        year, month, day = (int(g) for g in match.groups())
    else:
        match = re.fullmatch(r"(令和|平成|R|H)(\d{1,2}|元)[-/.年](\d{1,2})[-/.月](\d{1,2})日?", text)
        if not match:
            raise ValueParseError(f"日付として読めません（{value}）")
        era, era_year, month_text, day_text = match.groups()
        year = _ERAS[era] + (1 if era_year == "元" else int(era_year))
        month, day = int(month_text), int(day_text)
    try:
        return date(year, month, day)
    except ValueError:
        raise ValueParseError(f"ありえない日付です（{value}）") from None


def yen(amount: Decimal) -> str:
    """報告用の金額の書き方（例: 55,000円）。"""
    return f"{int(amount):,}円"


# ---------------------------------------------------------------- 1件の検査


def exact_tax(amount: Decimal, rate: Decimal, basis: str) -> Decimal:
    """端数処理をする前の消費税額。税込の金額からは 税率/(100+税率) で割り戻す。"""
    with localcontext() as ctx:
        ctx.prec = 40
        if basis == BASIS_INCLUDED:
            return amount * rate / (Decimal(100) + rate)
        return amount * rate / Decimal(100)


def rounded_taxes(amount: Decimal, rate: Decimal, basis: str) -> "OrderedDict[str, Decimal]":
    """切り捨て・四捨五入・切り上げそれぞれの消費税額。"""
    exact = exact_tax(amount, rate, basis)
    return OrderedDict((name, exact.quantize(Decimal(1), rounding=mode)) for name, mode in ROUNDINGS)


def _describe_candidates(candidates: "OrderedDict[str, Decimal]") -> str:
    return "・".join(f"{name}なら {yen(v)}" for name, v in candidates.items())


def _evaluate_money(money: Dict[str, Union[Decimal, None, str]], basis: str):
    """金額を税抜にそろえ、税額と合計を検算する。

    (問題, 数値, 集計に入れられるか, 読めないために決められない数値のキー) を返す。
    """
    issues: List[Issue] = []
    nums: Dict[str, Optional[Decimal]] = {k: None for k in SUM_KEYS}
    nums["amount_due"] = None
    unknown = set()
    complete = True
    gross_sum = Decimal(0)
    has_line = False
    missing = []   # 消費税額が書かれていない税率（あとで合計と照らして決める）

    for prefix, rate, label in RATES:
        amount, tax = money[f"{prefix}_amount"], money[f"{prefix}_tax"]
        net_key, tax_key = "net" + prefix[4:], "tax" + prefix[4:]
        if amount is None and tax is None:
            continue
        has_line = True
        if amount is None or amount == UNREADABLE:
            issues.append(Issue(CHECK, f"{label}対象の金額が読めません" if amount == UNREADABLE
                                else f"{label}の消費税額はありますが、対象の金額がありません"))
            complete = False
            unknown.add(net_key)
            if isinstance(tax, Decimal):
                nums[tax_key] = tax
            else:
                unknown.add(tax_key)
            continue
        candidates = rounded_taxes(amount, rate, basis)
        if tax == UNREADABLE:
            issues.append(Issue(CHECK, f"{label}の消費税額が読めません（計算では "
                                       f"{_describe_candidates(candidates)}）"))
            complete = False
            unknown.add(tax_key)
            if basis == BASIS_INCLUDED:
                unknown.add(net_key)
            else:
                nums[net_key] = amount
            continue
        if tax is None:
            missing.append((net_key, tax_key, label, amount, candidates))
            continue
        if tax not in candidates.values():
            issues.append(Issue(ERROR, f"{label}の消費税額が合いません。書類は {yen(tax)}、"
                                       f"{basis}{yen(amount)}から計算すると "
                                       f"{_describe_candidates(candidates)}です。"
                                       "税率の取り違え・読み違い・商品ごとの端数処理の疑いがあります"))
        net = amount - tax if basis == BASIS_INCLUDED else amount
        nums[net_key] = net
        nums[tax_key] = tax
        gross_sum += net + tax

    non_taxable = money["non_taxable_amount"]
    if non_taxable == UNREADABLE:
        issues.append(Issue(CHECK, "対象外・非課税の金額が読めません"))
        complete = False
        unknown.add("non_taxable")
    elif non_taxable is not None:
        nums["non_taxable"] = non_taxable
        gross_sum += non_taxable
        has_line = True

    total = money["total"]
    total_reported = False
    if missing:
        added, total_reported = _fill_missing_taxes(missing, basis, total, gross_sum, complete, nums, issues)
        gross_sum += added
    if total == UNREADABLE:
        issues.append(Issue(CHECK, "合計が読めません"
                                   + (f"（税率ごとの金額から計算すると {yen(gross_sum)}）"
                                      if complete and has_line else "")))
        complete = False
        unknown.add("total")
    elif not has_line:
        complete = False
        if total is None:
            issues.append(Issue(CHECK, "金額が1つも書かれていません"))
        else:
            nums["total"] = total
            issues.append(Issue(CHECK, "税率ごとの金額がありません。合計だけでは消費税を分けられないので、"
                                       "集計に入れていません"))
    elif total is None:
        if complete:
            nums["total"] = gross_sum
            issues.append(Issue(NOTE, f"合計が書かれていないため、計算した {yen(gross_sum)} を入れました"))
        else:
            unknown.add("total")
    else:
        nums["total"] = total
        if complete and total != gross_sum and not total_reported:
            issues.append(Issue(ERROR, f"合計が合いません。書類の合計は {yen(total)}、"
                                       f"税率ごとの金額から計算すると {yen(gross_sum)}"
                                       f"（差 {yen(total - gross_sum)}）です"))

    withholding, amount_due = money["withholding_tax"], money["amount_due"]
    if withholding == UNREADABLE:
        issues.append(Issue(CHECK, "源泉徴収税額が読めません"))
        complete = False
        unknown.add("withholding")
    elif withholding is not None:
        nums["withholding"] = withholding
    if amount_due == UNREADABLE:
        issues.append(Issue(CHECK, "差引支払額が読めません"))
        unknown.add("amount_due")
    elif amount_due is not None:
        nums["amount_due"] = amount_due
        if isinstance(nums["total"], Decimal) and withholding != UNREADABLE:
            expected_due = nums["total"] - (withholding or Decimal(0))
            if amount_due != expected_due:
                if withholding is None:
                    issues.append(Issue(CHECK, f"差引支払額 {yen(amount_due)} が合計 {yen(nums['total'])} と"
                                               "違います。源泉徴収などの差し引きが記録にありません"))
                else:
                    issues.append(Issue(ERROR, f"差引支払額が合いません。書類は {yen(amount_due)}、"
                                               f"合計 − 源泉徴収税額 で計算すると {yen(expected_due)} です"))
    elif withholding is not None and isinstance(nums["total"], Decimal):
        nums["amount_due"] = nums["total"] - withholding
        issues.append(Issue(NOTE, f"差引支払額が書かれていないため、計算した {yen(nums['amount_due'])} を入れました"))
    return issues, nums, complete, unknown


def _fill_missing_taxes(missing, basis: str, total, known_sum: Decimal, complete: bool,
                        nums: Dict[str, Optional[Decimal]], issues: List[Issue]) -> Tuple[Decimal, bool]:
    """消費税額が書かれていない税率の税額を計算して入れる。(足した額, 合計の誤りを知らせ済みか) を返す。

    税抜の書類は、切り捨て・四捨五入・切り上げのうち合計に合う方法を選ぶ（どれも合わなければ【誤り】）。
    税込の書類は、どの方法でも合計が変わらないので切り捨てで計算する。
    """
    names = [name for name, _ in ROUNDINGS]

    def apply(choice: Sequence[str]) -> Decimal:
        added = Decimal(0)
        for (net_key, tax_key, _label, amount, candidates), name in zip(missing, choice):
            tax = candidates[name]
            nums[tax_key] = tax
            nums[net_key] = amount - tax if basis == BASIS_INCLUDED else amount
            added += nums[net_key] + tax
        return added

    def note_each(how: str = "", why: str = "") -> None:
        for _net_key, tax_key, label, _amount, candidates in missing:
            tax = nums[tax_key]
            methods = "・".join(n for n in names if candidates[n] == tax)
            issues.append(Issue(NOTE, f"{label}の消費税額が書かれていないため、{how}「{methods}」で計算した "
                                      f"{yen(tax)} を入れました{why}"))

    if basis == BASIS_INCLUDED:
        added = apply(["切り捨て"] * len(missing))
        note_each()
        return added, False
    if isinstance(total, Decimal) and complete:
        amounts = sum((line[3] for line in missing), Decimal(0))
        target = total - known_sum - amounts
        tries = [[n] * len(missing) for n in names] + [list(c) for c in product(names, repeat=len(missing))]
        for choice in tries:
            if sum((line[4][n] for line, n in zip(missing, choice)), Decimal(0)) == target:
                added = apply(choice)
                note_each(how="合計に合う")
                return added, False
        added = apply(["切り捨て"] * len(missing))
        issues.append(Issue(ERROR, "消費税額が書かれていないため計算しましたが、切り捨て・四捨五入・切り上げの"
                                   f"どれでも合計 {yen(total)} に合いません（切り捨てで計算すると "
                                   f"{yen(known_sum + added)}）。金額の読み違いの疑いがあります"))
        return added, True
    added = apply(["切り捨て"] * len(missing))
    note_each(why="（合計と照らし合わせられないため、方法は確かめられていません）")
    return added, False


def _text(value) -> Union[str, None]:
    if value is None:
        return None
    if is_unreadable(value):
        return UNREADABLE
    text = str(value).strip()
    return text or None


def build_record(raw: dict, origin: str, today: date) -> Record:
    """記録（JSON の1件）を検査して Record にする。"""
    issues: List[Issue] = []

    source_file = _text(raw.get("source_file")) or origin
    doc_type = _text(raw.get("doc_type")) or ""

    vendor_name = _text(raw.get("vendor_name"))
    if vendor_name is None:
        issues.append(Issue(CHECK, "取引先名がありません"))
    elif vendor_name == UNREADABLE:
        issues.append(Issue(CHECK, "取引先名が読めません"))

    reg_value = _text(raw.get("registration_number"))
    reg_digits = None
    if reg_value is None:
        reg_text = ""
        issues.append(Issue(CHECK, "登録番号が書かれていません（免税事業者の可能性があります。"
                                   "仕入税額控除の扱いは税理士などに確かめてください）"))
    elif reg_value == UNREADABLE:
        reg_text = UNREADABLE
        issues.append(Issue(CHECK, "登録番号が読めません"))
    else:
        reg_text, reg_digits, reg_issues = check_registration(reg_value)
        issues.extend(reg_issues)

    def read_date(key: str, label: str):
        raw_value = raw.get(key)
        try:
            parsed = parse_date(raw_value)
        except ValueParseError as exc:
            issues.append(Issue(CHECK, f"{label}: {exc}"))
            return None, str(raw_value)
        if parsed == UNREADABLE:
            issues.append(Issue(CHECK, f"{label}が読めません"))
            return None, UNREADABLE
        if parsed is None:
            return None, ""
        return parsed, parsed.isoformat()

    issue_date, issue_text = read_date("issue_date", "発行日")
    if issue_date is None and issue_text == "":
        issues.append(Issue(CHECK, "発行日がありません"))
    elif issue_date and issue_date > today:
        issues.append(Issue(CHECK, f"発行日 {issue_date.isoformat()} が今日より後です。"
                                   "年の読み違い（和暦の変換など）の疑いがあります"))
    due_date, due_text = read_date("due_date", "支払期限")
    if issue_date and due_date and due_date < issue_date:
        issues.append(Issue(CHECK, f"支払期限 {due_text} が発行日 {issue_text} より前です"))

    invoice_number = _text(raw.get("invoice_number")) or ""
    if invoice_number == UNREADABLE:
        issues.append(Issue(CHECK, "請求書番号が読めません"))

    money: Dict[str, Union[Decimal, None, str]] = {}
    money_text: Dict[str, str] = {}
    for key in MONEY_FIELDS:
        try:
            money[key] = parse_amount(raw.get(key))
        except ValueParseError as exc:
            issues.append(Issue(CHECK, f"{FIELDS[key]}: {exc}"))
            money[key] = UNREADABLE

    basis_value = nfkc(str(raw.get("price_basis") or "")).strip()
    basis = BASIS_WORDS.get(basis_value.replace(" ", ""), "")
    has_rate_amount = any(money[f"{p}_amount"] is not None for p, _, _ in RATES)
    if basis:
        money_issues, nums, complete, unknown = _evaluate_money(money, basis)
    elif not has_rate_amount:
        money_issues, nums, complete, unknown = _evaluate_money(money, BASIS_EXCLUDED)
    else:
        basis, money_issues, nums, complete, unknown = _infer_basis(money, basis_value)
    issues.extend(money_issues)

    for key in MONEY_FIELDS:
        value = money[key]
        money_text[key] = UNREADABLE if value == UNREADABLE else ("" if value is None else str(int(value)))

    return Record(origin=origin, source_file=source_file, doc_type=doc_type, vendor_name=vendor_name,
                  registration_text=reg_text, registration_digits=reg_digits,
                  issue_date=issue_date, issue_date_text=issue_text, invoice_number=invoice_number,
                  due_date_text=due_text, basis=basis, nums=nums, money_text=money_text,
                  unknown=unknown, complete=complete, notes=_text(raw.get("notes")) or "", issues=issues)


def _infer_basis(money, written: str):
    """税抜か税込かが書かれていないとき、合計が合う方を選ぶ。決められなければ集計に入れない。"""
    fits = []
    for basis in (BASIS_EXCLUDED, BASIS_INCLUDED):
        issues, nums, complete, unknown = _evaluate_money(money, basis)
        if complete and not any(i.level == ERROR for i in issues):
            fits.append((basis, issues, nums, complete, unknown))
    head = (f"金額の表示「{written}」が分かりません（税抜か税込と書いてください）" if written
            else "税率ごとの金額が税抜か税込かが書かれていません")
    if len(fits) == 1:
        basis, issues, nums, complete, unknown = fits[0]
        note = Issue(NOTE, f"{head}。合計が合う「{basis}」として計算しました")
        return basis, [note] + issues, nums, complete, unknown
    issues, nums, _, unknown = _evaluate_money(money, BASIS_EXCLUDED)
    # 税抜の金額は決められないので、書類に書かれた税額と合計のほかは空けて【要確認】にする
    for prefix, _, _ in RATES:
        if money[f"{prefix}_amount"] is None and money[f"{prefix}_tax"] is None:
            continue
        unknown.add("net" + prefix[4:])
        nums["net" + prefix[4:]] = None
        if not isinstance(money[f"{prefix}_tax"], Decimal):
            unknown.add("tax" + prefix[4:])
            nums["tax" + prefix[4:]] = None
    if not isinstance(money["total"], Decimal):
        unknown.add("total")
        nums["total"] = None
    kept = [i for i in issues if i.level == CHECK]
    return "", [Issue(CHECK, f"{head}。どちらか決められないので、集計に入れていません")] + kept, nums, False, unknown


# ---------------------------------------------------------------- 読み込み


def _records_from_json(data, origin: str) -> List[Tuple[dict, str]]:
    if isinstance(data, dict) and "records" in data and isinstance(data["records"], list):
        data = data["records"]
    if isinstance(data, dict):
        return [(data, origin)]
    if isinstance(data, list):
        out = []
        for n, item in enumerate(data, start=1):
            if not isinstance(item, dict):
                raise InputError(f"{origin} の {n} 件目が {{ }} で囲んだ記録になっていません")
            out.append((item, f"{origin} の {n} 件目"))
        return out
    raise InputError(f"{origin} は記録（{{ }}）か記録の並び（[ ]）にしてください")


def load_raw(path: Union[str, Path], max_records: int = DEFAULT_MAX_RECORDS,
             max_file_bytes: int = DEFAULT_MAX_FILE_MB * 1024 * 1024) -> List[Tuple[dict, str]]:
    """JSON のファイル1つ、または *.json の入ったフォルダから記録を読む。

    1つでも読めないファイルや知らない項目名があれば InputError で止める（黙って抜けを作らない）。
    記録の数が max_records を、ファイル1つの大きさが max_file_bytes を超えても止める。
    """
    path = Path(path)
    if path.is_dir():
        files = sorted(p for p in path.iterdir() if p.is_file() and p.suffix.lower() == ".json")
        if not files:
            raise InputError(f"フォルダ {path} に記録（.json）が1つもありません")
    elif path.is_file():
        files = [path]
    else:
        raise InputError(f"記録が見つかりません: {path}")

    items: List[Tuple[dict, str]] = []
    if len(files) > max_records:
        raise InputError(_too_many(len(files), max_records))
    for file in files:
        try:
            size = file.stat().st_size
        except OSError as exc:
            raise InputError(f"{file.name} を開けません（{exc.strerror}）") from None
        if size > max_file_bytes:
            raise InputError(f"{file.name} が大きすぎます（{size / 1024 / 1024:.1f}MB。上限は "
                             f"{max_file_bytes / 1024 / 1024:g}MB）。記録は書類1枚ごとのファイルに分けてください。"
                             "どうしても1つのファイルで読むときは --max-file-mb <MB> を付けて上限を上げます")
        try:
            text = file.read_text(encoding="utf-8-sig")
        except UnicodeDecodeError:
            raise InputError(f"{file.name} の文字コードが UTF-8 ではありません") from None
        except OSError as exc:
            raise InputError(f"{file.name} を開けません（{exc.strerror}）") from None
        if not text.strip():
            raise InputError(f"{file.name} が空です")
        try:
            data = json.loads(text)
        except json.JSONDecodeError as exc:
            raise InputError(f"{file.name} の JSON の書き方が正しくありません"
                             f"（{exc.lineno}行目 {exc.colno}文字目）") from None
        items.extend(_records_from_json(data, file.name))
        if len(items) > max_records:
            raise InputError(_too_many(len(items), max_records, at_least=True))

    if not items:
        raise InputError("書類の記録が1件もありません")
    for item, origin in items:
        unknown = [k for k in item if k not in FIELDS]
        if unknown:
            raise InputError(f"{origin} に知らない項目名があります: {', '.join(unknown)}。"
                             f"使える項目名: {', '.join(FIELDS)}")
    return items


def _too_many(count: int, limit: int, at_least: bool = False) -> str:
    return (f"記録が多すぎます（{count}件{'以上' if at_least else ''}。1回の上限は {limit}件）。"
            "月ごとなどに分けてまとめてください。分けられないときは --max-records <件数> を付けて上限を上げます")


def load_records(path: Union[str, Path], today: Optional[date] = None, max_records: int = DEFAULT_MAX_RECORDS,
                 max_file_bytes: int = DEFAULT_MAX_FILE_MB * 1024 * 1024) -> List[Record]:
    """記録を読み、1件ずつ検査する。同じファイル名の記録が2つあれば InputError。

    source_file は1回のまとめの中で重ならないので、集計から外す・入れる指定（--exclude・--confirm）の目印になる。
    """
    today = today or date.today()
    records = [build_record(item, origin, today)
               for item, origin in load_raw(path, max_records=max_records, max_file_bytes=max_file_bytes)]
    seen: Dict[str, str] = {}
    for r in records:
        if r.source_file in seen:
            raise InputError(f"同じファイル名（{r.source_file}）の記録が2つあります（{seen[r.source_file]} と "
                             f"{r.origin}）。1枚の書類に記録は1つです。1つのファイルに書類が何枚もあるときは"
                             f"「{r.source_file}#1」「{r.source_file}#2」のように分けてください")
        seen[r.source_file] = r.origin
    return records


# ---------------------------------------------------------------- 重複


_CORPORATE_WORDS = (
    "株式会社", "有限会社", "合同会社", "合資会社", "合名会社", "一般社団法人", "一般財団法人",
    "公益社団法人", "公益財団法人", "特定非営利活動法人", "NPO法人", "医療法人", "社会福祉法人",
    "学校法人", "(株)", "(有)", "(同)", "(資)", "(名)", "(社)", "(財)", "(医)", "(福)", "(学)", "(特非)",
)


def vendor_key(name: str) -> str:
    """取引先名を比べるための形（株式会社・㈱・空白・全角半角・大文字小文字の違いを無くす）。"""
    text = re.sub(r"\s", "", nfkc(name))
    for word in _CORPORATE_WORDS:
        text = text.replace(word, "")
    return text.lower()


def invoice_number_key(number: str) -> str:
    """請求書番号を比べるための形。見せる値は変えない。

    全角半角・大文字小文字・空白・ハイフン類・先頭の「No.」「#」と、数字の頭の0を無視する
    （INV-0012 = INV0012、No.0012 = 12）。
    """
    text = re.sub(r"\s", "", nfkc(number)).upper()
    text = re.sub(r"^(NO\.?|#)", "", text)
    text = re.sub(r"[-‐‑‒–—―−ーｰ_]", "", text)
    return re.sub(r"(?<!\d)0+(?=\d)", "", text)


def _number_shape(number: str) -> str:
    """請求書番号の書き方（全角半角・大文字小文字・前後の空白だけをそろえる）。"""
    return nfkc(number).strip().upper()


@dataclass
class Duplicate:
    level: str        # 重複・重複の疑い・打ち消しの組
    reason: str
    records: List[Record]

    @property
    def is_duplicate(self) -> bool:
        return self.level != OFFSET

    @property
    def resolved(self) -> bool:
        """重複の組が片づいたか: 集計に残っているのが1件以下（利用者が外した）か、残りをすべて利用者が確かめて入れたか。"""
        left = [r for r in self.records if not r.excluded]
        return self.is_duplicate and (len(left) <= 1 or all(r.confirmed for r in left))


DUP_SURE = "重複"
DUP_MAYBE = "重複の疑い"
OFFSET = "打ち消しの組"


class _Groups:
    """記録の組をまとめる（同じ組を二度知らせないため）。"""

    def __init__(self, records: Sequence[Record]):
        self.parent = {id(r): id(r) for r in records}

    def find(self, key: int) -> int:
        while self.parent[key] != key:
            self.parent[key] = self.parent[self.parent[key]]
            key = self.parent[key]
        return key

    def join(self, a: Record, b: Record) -> None:
        self.parent[self.find(id(a))] = self.find(id(b))


def _registrations_by_name(records: Sequence[Record]) -> "OrderedDict[str, List[str]]":
    """取引先名の形ごとに、検査に通った登録番号を出てきた順に重ならないよう並べる。"""
    found: "OrderedDict[str, List[str]]" = OrderedDict()
    for r in records:
        if r.registration_digits and r.vendor_key:
            regs = found.setdefault(r.vendor_key, [])
            if r.registration_digits not in regs:
                regs.append(r.registration_digits)
    return found


def _name_to_registration(records: Sequence[Record]) -> Dict[str, str]:
    """登録番号の無い書類を、同じ名前の書類の登録番号に結びつけるための表。

    同じ名前に違う登録番号が2つ以上あるときは、どちらの取引先か決められないので結びつけない。
    """
    return {name: regs[0] for name, regs in _registrations_by_name(records).items() if len(regs) == 1}


def find_duplicates(records: Sequence[Record]) -> List[Duplicate]:
    """同じ取引先の書類どうしを比べ、重複・重複の疑い・打ち消しの組を探す。消さずに知らせるだけ。

    同じ請求書番号（ハイフン・空白・頭の0などを除いて同じ）のとき:
      - 合計の符号が逆（片方がマイナス）なら「打ち消しの組」（返品・訂正の可能性。重複ではない）
      - 発行日と合計がどちらも違うなら「重複の疑い」（番号の振り直しの可能性）
      - 書き方が違う（1-2 と 12、INV-1-0 と INV-10 など）なら「重複の疑い」（両方の書き方を見せる）
      - それ以外は「重複」
    番号が同じでなくても、発行日と合計が同じなら「重複の疑い」。
    取引先は、登録番号が検査に通っていれば番号で、無ければ名前の形で比べる。同じ名前に違う登録番号が
    あるときは、番号の無い書類を、その名前のどの登録番号の書類とも比べる（どちらの取引先か決められない
    ので、見逃して二重に数えないため）。同じ2件を二度は知らせない。
    """
    name_to_reg = _name_to_registration(records)
    regs_by_name = _registrations_by_name(records)

    def same_vendor_key(r: Record) -> Optional[str]:
        if r.registration_digits:
            return "番号:" + r.registration_digits
        if r.vendor_key:
            reg = name_to_reg.get(r.vendor_key)
            return "番号:" + reg if reg else "名前:" + r.vendor_key
        return None

    def number_key(r: Record) -> Optional[str]:
        if r.invoice_number and r.invoice_number != UNREADABLE:
            return invoice_number_key(r.invoice_number) or None
        return None

    def total_of(r: Record) -> Optional[Decimal]:
        value = r.nums.get("total")
        return value if isinstance(value, Decimal) and "total" not in r.unknown else None

    buckets: "OrderedDict[str, List[Record]]" = OrderedDict()
    for r in records:
        vkey = same_vendor_key(r)
        if vkey:
            buckets.setdefault(vkey, []).append(r)

    order = {id(r): n for n, r in enumerate(records)}
    pairs: List[Tuple[Record, Record]] = [pair for group in buckets.values() for pair in combinations(group, 2)]
    # 同じ名前に登録番号が2つ以上: 番号の無い書類は、名前の組に入れたうえで、どの番号の組とも比べる
    for r in records:
        regs = regs_by_name.get(r.vendor_key) if not r.registration_digits and r.vendor_key else None
        if not regs or len(regs) < 2:
            continue
        for reg in regs:
            for other in buckets.get("番号:" + reg, []):
                pairs.append((r, other) if order[id(r)] < order[id(other)] else (other, r))

    def unclear(r: Record) -> bool:
        """登録番号が無く、同じ名前に登録番号が2つ以上ある（どちらの取引先か決められない）書類か。"""
        return not r.registration_digits and len(regs_by_name.get(r.vendor_key, ())) >= 2

    sure = _Groups(records)
    sure_pairs: List[Tuple[Record, Record]] = []
    # 番号の無い書類と、番号のある書類の「重複」の組は後で決める（番号の違う2件を、間接に1つの組にしないため）
    deferred: List[Tuple[Record, Record]] = []
    found: List[Duplicate] = []
    for a, b in pairs:
        ta, tb = total_of(a), total_of(b)
        date_differs = bool(a.issue_date and b.issue_date and a.issue_date != b.issue_date)
        total_differs = ta is not None and tb is not None and ta != tb
        na, nb = number_key(a), number_key(b)
        if na and na == nb:
            same_shape = _number_shape(a.invoice_number) == _number_shape(b.invoice_number)
            numbers = (f"請求書番号（{a.invoice_number}）" if same_shape
                       else f"請求書番号（{a.invoice_number} と {b.invoice_number}）")
            if ta is not None and tb is not None and ta * tb < 0:
                found.append(Duplicate(OFFSET, f"同じ{numbers}で、合計の符号が逆"
                                               f"（{yen(ta)} と {yen(tb)}）。返品・訂正の可能性があります", [a, b]))
            elif date_differs and total_differs:
                reason = (f"同じ取引先・同じ{numbers}ですが、"
                          "発行日も合計も違います。番号の振り直しの可能性があります")
                found.append(Duplicate(DUP_MAYBE, reason, [a, b]))
            elif not same_shape:
                reason = (f"同じ取引先で、{numbers}の書き方だけが違います"
                          "（ハイフン・空白・頭の0などを除くと同じ）。同じ番号か、別の番号か確かめてください")
                found.append(Duplicate(DUP_MAYBE, reason, [a, b]))
            elif unclear(a) != unclear(b):
                deferred.append((a, b) if unclear(a) else (b, a))
            else:
                sure.join(a, b)
                sure_pairs.append((a, b))
        elif a.issue_date and a.issue_date == b.issue_date and ta is not None and ta == tb:
            reason = f"同じ取引先・同じ発行日（{a.issue_date.isoformat()}）・同じ合計（{yen(ta)}）"
            if na and nb:
                reason += "。請求書番号は別々なので、別の取引の可能性もあります"
            found.append(Duplicate(DUP_MAYBE, reason, [a, b]))

    found = _settle_unclear(deferred, sure, sure_pairs, order, name_to_reg) + found

    clusters: "OrderedDict[int, List[Record]]" = OrderedDict()
    for a, b in sure_pairs:
        cluster = clusters.setdefault(sure.find(id(a)), [])
        for r in (a, b):
            if all(r is not c for c in cluster):
                cluster.append(r)
    sure_found = []
    for cluster in clusters.values():
        cluster.sort(key=lambda r: order[id(r)])
        sure_found.append(Duplicate(DUP_SURE, f"同じ取引先・同じ請求書番号（{cluster[0].invoice_number}）", cluster))
    return sure_found + found


def _settle_unclear(deferred: Sequence[Tuple[Record, Record]], sure: "_Groups",
                    sure_pairs: List[Tuple[Record, Record]], order: Dict[int, int],
                    name_to_reg: Dict[str, str]) -> List[Duplicate]:
    """登録番号の無い書類と、番号のある書類の「重複」の組を決める。

    番号の無い書類（とその「重複」の仲間）の相手が1つの登録番号だけなら、これまでどおり「重複」にまとめる。
    相手の登録番号が2つ以上なら、どちらの取引先か決められないので、1組ずつ「重複の疑い」にする
    （番号の違う書類どうしを同じ「重複」の組に入れず、別の取引先の書類を外させないため）。
    """
    def reg_of(r: Record) -> Optional[str]:
        """その書類に効く登録番号（書類に無ければ、別の名前で結びついた番号）。"""
        return r.registration_digits or (name_to_reg.get(r.vendor_key) if r.vendor_key else None)

    by_group: "OrderedDict[int, List[Tuple[Record, Record]]]" = OrderedDict()
    for unclear_doc, other in deferred:
        by_group.setdefault(sure.find(id(unclear_doc)), []).append((unclear_doc, other))
    found: List[Duplicate] = []
    for pairs in by_group.values():
        if len({reg_of(other) for _, other in pairs}) == 1:
            for a, b in pairs:
                sure.join(a, b)
                sure_pairs.append((a, b) if order[id(a)] < order[id(b)] else (b, a))
            continue
        for unclear_doc, other in pairs:
            partners = [o for u, o in pairs if u is unclear_doc]
            listed = " と ".join(f"{o.source_file}（登録番号 T{reg_of(o)}）" if reg_of(o) else o.source_file
                                for o in partners)
            reason = (f"同じ取引先名・同じ請求書番号（{unclear_doc.invoice_number}）ですが、"
                      f"{unclear_doc.source_file} には登録番号が無く、どちらの取引先か決められません。"
                      f"{unclear_doc.source_file} は {listed} のどちらかと重複の疑いがあります"
                      "（登録番号の違う書類どうしは、別の取引先の可能性があります）")
            members = sorted([unclear_doc, other], key=lambda r: order[id(r)])
            found.append(Duplicate(DUP_MAYBE, reason, members))
    return found


def _names_in_order(records: Sequence[Record]) -> List[str]:
    """記録の取引先名を、表記のゆれ（㈱と株式会社など）を除いて重ならないように、出てきた順に並べる。"""
    names: "OrderedDict[str, str]" = OrderedDict()
    for r in records:
        if r.vendor_key:
            names.setdefault(r.vendor_key, r.display_name)
    return list(names.values())


@dataclass
class NameVariant:
    registration: str      # T と 13桁
    names: List[str]
    records: List[Record]


def find_name_variants(records: Sequence[Record]) -> List[NameVariant]:
    """同じ登録番号（検査に通ったもの）なのに、取引先名が違う書類の組を探す。

    店名と会社名の違い（レシートの店名と、請求書の会社名）のこともあれば、登録番号の読み違いのこともある。
    """
    groups: "OrderedDict[str, List[Record]]" = OrderedDict()
    for r in records:
        if r.registration_digits:
            groups.setdefault(r.registration_digits, []).append(r)
    found = []
    for digits, group in groups.items():
        names = _names_in_order(group)
        if len(names) > 1:
            found.append(NameVariant("T" + digits, names, group))
    return found


def mark_name_variants(variants: Sequence[NameVariant]) -> None:
    """取引先名が違う組を、それぞれの記録の確認メモにも書く。"""
    for v in variants:
        for r in v.records:
            r.issues.append(Issue(NOTE, name_variant_message(v), kind="names"))


def name_variant_message(v: NameVariant) -> str:
    return (f"同じ登録番号 {v.registration} の書類に、違う取引先名があります（{'・'.join(v.names)}）。"
            "店名と会社名の違いなら問題ありません。別の取引先なら、登録番号の読み違いの疑いがあります")


@dataclass
class SharedName:
    name: str                  # 取引先名（最初に出てきた書き方）
    registrations: List[str]   # T と 13桁
    records: List[Record]


def find_shared_names(records: Sequence[Record]) -> List[SharedName]:
    """同じ取引先名（株式会社・㈱などの違いを除く）なのに、違う登録番号がある書類の組を探す。

    別の取引先が同じ名前のこともあれば、登録番号の読み違いのこともある。取引先別の集計では番号ごとに分ける。
    """
    found = []
    for name, regs in _registrations_by_name(records).items():
        if len(regs) > 1:
            members = [r for r in records if r.vendor_key == name]
            found.append(SharedName(members[0].display_name, ["T" + d for d in regs], members))
    return found


def shared_name_message(s: SharedName) -> str:
    return (f"同じ取引先名「{s.name}」に、違う登録番号があります（{'・'.join(s.registrations)}）。"
            "別の取引先なら問題ありません（取引先別の集計は番号ごとに分けています）。"
            "同じ取引先なら、登録番号の読み違いの疑いがあります。登録番号の無い書類は、どちらの取引先か決めずに名前で数えています")


def mark_shared_names(shared: Sequence[SharedName]) -> None:
    """同じ名前で登録番号が違う組を、それぞれの記録の確認メモに【要確認】として書く。"""
    for s in shared:
        for r in s.records:
            r.issues.append(Issue(CHECK, shared_name_message(s), kind="regs"))


EXCLUDED_MARK = "（外し済み）"


def file_label(r: Record) -> str:
    """重複の知らせに出すファイル名。集計から外した書類には「（外し済み）」を付ける。"""
    return r.source_file + (EXCLUDED_MARK if r.excluded else "")


def mark_duplicates(duplicates: Sequence[Duplicate]) -> None:
    """重複の候補と打ち消しの組を、それぞれの記録の確認メモにも書く（一覧の CSV で見えるように）。

    集計から外す書類を決めた後に呼ぶ。外して片づいた組は【メモ】にし、外した書類に「（外し済み）」を付ける。
    """
    for d in duplicates:
        for r in d.records:
            others = "・".join(file_label(o) for o in d.records if o is not r)
            message = f"{d.level}: {others} と{d.reason}"
            if r.excluded:
                message += "。この書類は集計から外し済み"
            elif d.resolved and r.confirmed and sum(1 for o in d.records if not o.excluded) > 1:
                message += "。確かめて別の書類と決めたため、集計に入れています"
            elif d.resolved:
                message += "。ほかの書類を集計から外し済みのため、二重には計上していません"
            elif r.confirmed:
                message += "。この書類は確かめて集計に入れています"
            else:
                message += "。どれを外すか決まるまで、集計の金額には入れず保留にしています"
            level = CHECK if d.is_duplicate and not d.resolved and not r.confirmed else NOTE
            r.issues.append(Issue(level, message, kind="duplicate"))


# ---------------------------------------------------------------- 集計


@dataclass
class TallyRow:
    label: str
    registration: str = ""
    count: int = 0
    pending: int = 0                 # 金額不足（読めない・決められない金額がある）
    held: int = 0                    # 保留（【誤り】か、決まっていない重複の候補）
    held_total: Decimal = Decimal(0)  # 保留にした書類の合計（税込）
    unsure: int = 0                  # 合計に入れたが【要確認】か【誤り】が残る書類（登録番号が無いなど。税務上の確かめが要る）
    unsure_total: Decimal = Decimal(0)  # その書類の合計（税込）。合計（税込）の内数
    sums: Dict[str, Decimal] = field(default_factory=lambda: {k: Decimal(0) for k in SUM_KEYS})

    def add(self, record: Record) -> None:
        """1件を数える。金額を足すのは「入れた」書類だけ（【要確認】だけの書類を含む。その分は unsure に内数で数える）。"""
        self.count += 1
        status = record.tally_status
        if status == INCOMPLETE:
            self.pending += 1
            return
        if status == HELD:
            self.held += 1
            total = record.nums.get("total")
            if isinstance(total, Decimal):
                self.held_total += total
            return
        for key in SUM_KEYS:
            value = record.nums.get(key)
            if isinstance(value, Decimal):
                self.sums[key] += value
        if record.result != RESULT_OK:
            self.unsure += 1
            total = record.nums.get("total")
            if isinstance(total, Decimal):
                self.unsure_total += total


UNKNOWN_MONTH = "日付不明"


def tally(records: Sequence[Record], by: str) -> List[TallyRow]:
    """発行日の月ごと（by="month"）か取引先ごと（by="vendor"）に足し上げる。

    金額が読めない・決められない記録は件数にだけ数え、金額は足さない（「金額不足の件数」）。
    【誤り】や決まっていない重複の候補は、金額の列に足さず「保留」として件数と合計を別に数える。
    【要確認】だけの書類（登録番号が無いなど）は金額の列に足し、その件数と合計を「うち要確認」として内数で示す
    （金額は書類のとおりでも、仕入税額控除の対象になるかは別に確かめが要るため）。
    """
    rows: "OrderedDict[str, TallyRow]" = OrderedDict()
    if by == "month":
        for r in records:
            key = r.issue_date.strftime("%Y-%m") if r.issue_date else UNKNOWN_MONTH
            rows.setdefault(key, TallyRow(label=key)).add(r)
        return sorted(rows.values(), key=lambda row: (row.label == UNKNOWN_MONTH, row.label))
    if by == "vendor":
        name_to_reg = _name_to_registration(records)
        members: Dict[str, List[Record]] = {}
        for r in records:
            reg = r.registration_digits or (name_to_reg.get(r.vendor_key) if r.vendor_key else None)
            key = "番号:" + reg if reg else "名前:" + (r.vendor_key or r.display_name)
            row = rows.setdefault(key, TallyRow(label=r.display_name, registration="T" + reg if reg else ""))
            row.add(r)
            members.setdefault(key, []).append(r)
        for key, row in rows.items():
            names = _names_in_order(members[key])
            if len(names) > 1:   # 同じ登録番号で取引先名が違うときは、名前を全部並べる
                row.label = " / ".join(names)
        return sorted(rows.values(), key=lambda row: (-row.sums["total"], row.label))
    raise ValueError("by は month か vendor です")


def grand_total(records: Sequence[Record]) -> TallyRow:
    row = TallyRow(label="合計")
    for r in records:
        row.add(r)
    return row


# ---------------------------------------------------------------- CSV


_FORMULA_FIRST = "=+-@−‐‑‒–—―"


def _safe_cell(text: str) -> str:
    """表計算ソフトで式として動かないように、式の始まりに見える文字の頭に ' を付ける（OWASP の推奨）。

    対象: 先頭がタブ・改行（CR・LF）のセルと、最初の空白でない文字が = + - @ のセル。
    全角の ＝ ＋ － ＠（日本語の Excel では式になる）も、全角半角をそろえてから見る。
    議事録メーカー（minutes-maker）の宿題一覧と同じ決まり。
    """
    if not text:
        return text
    if text[0] in "\t\r\n":
        return "'" + text
    first = text.lstrip()[:1]
    if first and nfkc(first)[:1] in _FORMULA_FIRST:
        return "'" + text
    return text


_LOOKS_NUMERIC = re.compile(r"[\d\s,./:%+\-]*\d[\d\s,./:%+\-]*|\d+(\.\d+)?[eE][+-]?\d+")


def _sheet_text(text: str) -> str:
    """Google スプレッドシートが数や日付に変えてしまう文字（0012・2026-11・1E5 など）の頭に ' を付ける。"""
    if text and not text.startswith("'") and _LOOKS_NUMERIC.fullmatch(nfkc(text).strip()):
        return "'" + text
    return text


def record_row(r: Record, for_sheets: bool = False) -> List[str]:
    """一覧の CSV の1行。for_sheets なら、請求書番号が数や日付に変わらないようにする。"""
    def num(key: str) -> str:
        value = r.nums.get(key)
        return "" if value is None else str(int(value))

    memo_parts = [f"【{i.level}】{i.message}" for i in r.issues]
    if r.notes:
        memo_parts.append(f"【書類のメモ】{r.notes}")
    memo = " / ".join(memo_parts)
    invoice_number = _safe_cell(r.invoice_number)
    if for_sheets:
        invoice_number = _sheet_text(invoice_number)
    text_cells = [_safe_cell(c) for c in (r.source_file, r.doc_type, r.vendor_name or "", r.registration_text,
                                          r.issue_date_text)]
    text_cells += [invoice_number] + [_safe_cell(c) for c in (r.due_date_text, r.basis)]
    money_cells = [UNREADABLE if key in r.unknown else num(key)
                   for key in ("net10", "tax10", "net8", "tax8", "non_taxable", "total",
                               "withholding", "amount_due")]
    return text_cells + money_cells + [r.result, r.tally_status, _safe_cell(memo)]


def looks_numeric(text: str) -> bool:
    """表計算ソフトが数や日付に変えてしまいそうな文字か。"""
    return bool(text) and bool(_LOOKS_NUMERIC.fullmatch(nfkc(text).strip()))


def summary_rows(rows: Sequence[TallyRow], by: str, for_sheets: bool = False) -> Tuple[List[str], List[List[str]]]:
    """集計の CSV の見出しと行。for_sheets なら、月（2026-10）や数に見える名前が日付や数に変わらないようにする。"""
    header = (SUMMARY_COLUMNS_MONTH if by == "month" else SUMMARY_COLUMNS_VENDOR) + SUMMARY_VALUE_COLUMNS
    out = []
    for row in rows:
        label = _safe_cell(row.label)
        if for_sheets:
            label = _sheet_text(label)
        head = [label] if by == "month" else [label, row.registration]
        out.append(head + [str(row.count)] + [str(int(row.sums[k])) for k in SUM_KEYS]
                   + [str(row.unsure), str(int(row.unsure_total)),
                      str(row.held), str(int(row.held_total)), str(row.pending)])
    return header, out


def write_csv(path: Union[str, Path], header: Sequence[str], rows: Sequence[Sequence[str]],
              bom: bool = True) -> None:
    """CSV を書く。既定は Excel で文字化けしない UTF-8（BOM 付き）・改行 CRLF。

    同じフォルダの一時ファイルに書き終えてから置き換えるので、途中で止まっても書きかけのファイルは残らない。
    """
    write_csv_all([(path, header, rows, bom)])


def write_csv_all(jobs) -> None:
    """いくつもの CSV を、全部書けたときだけまとめて置き換える。

    jobs は (path, header, rows, bom) の並び。rows は行の並びか、行の並びを返す関数。
    まず全部を同じフォルダの一時ファイルに書き、1つでも失敗したら一時ファイルを消して止める
    （前からあったファイルはそのまま）。全部書けてから置き換える（_replace_all）。
    置き換えの途中で失敗しても、前からあったファイルは全部前の中身に戻すので、古いものと新しいものが混ざらない。
    """
    temps: List[Tuple[str, Path]] = []
    try:
        for path, header, rows, bom in jobs:
            path = Path(path)
            fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.name}.", suffix=".tmp")
            temps.append((tmp, path))
            with os.fdopen(fd, "w", encoding="utf-8-sig" if bom else "utf-8", newline="") as f:
                writer = csv.writer(f, lineterminator="\r\n")
                writer.writerow(header)
                writer.writerows(rows() if callable(rows) else rows)
                f.flush()
                os.fsync(f.fileno())
            os.chmod(tmp, 0o666 & ~_current_umask())
    except BaseException:
        for tmp, _ in temps:
            try:
                os.unlink(tmp)
            except OSError:
                pass
        raise
    _replace_all(temps)


def _keep_aside(path: Path) -> Optional[Path]:
    """前からあるファイルの控えを同じフォルダに作る（.名前.英数字.bak）。ファイルが無ければ None。

    控えはハードリンクで作るので、元のファイルは置き換えるまでそのまま残る。
    ハードリンクを作れない場所（一部のネットワークのフォルダなど）では、中身を写して作る。
    """
    if not path.is_file():
        return None
    while True:
        backup = path.parent / f".{path.name}.{secrets.token_hex(6)}.bak"
        try:
            os.link(str(path), str(backup))
            return backup
        except FileExistsError:
            continue
        except OSError:
            break
    fd, name = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.name}.", suffix=".bak")
    os.close(fd)
    try:
        shutil.copyfile(str(path), name)
        shutil.copymode(str(path), name)
    except BaseException:
        os.unlink(name)
        raise
    return Path(name)


def _remove_quietly(path: Union[str, Path]) -> None:
    try:
        os.unlink(str(path))
    except OSError:
        pass


def _replace_all(temps: Sequence[Tuple[str, Path]]) -> None:
    """書き終えた一時ファイルで、まとめて置き換える（全部か、1つも変えないか）。

    1. 前からあるファイルの控えを、同じフォルダに作る
    2. 1つずつ置き換える
    3. 途中で失敗したら、置き換え済みのファイルを控えから前の中身に戻し（前に無かったファイルは消し）、
       残った一時ファイルと控えを消してから、元の失敗を知らせる
    4. 全部置き換えられたら、控えを消す
    戻すのにも失敗したときは、その控えを消さずに残し、置き場所を知らせる。
    """
    backups: List[Tuple[Path, Optional[Path]]] = []
    done: List[Tuple[Path, Optional[Path]]] = []
    try:
        for _, path in temps:
            backups.append((path, _keep_aside(path)))
        for (tmp, path), (_, backup) in zip(temps, backups):
            os.replace(tmp, str(path))
            done.append((path, backup))
    except BaseException as exc:
        left: List[Tuple[Path, Path]] = []  # 前の中身に戻せなかった (ファイル, 控え)
        for path, backup in reversed(done):
            try:
                if backup is None:
                    os.unlink(str(path))  # 前は無かったファイル
                else:
                    os.replace(str(backup), str(path))
            except OSError:
                if backup is not None:
                    left.append((path, backup))
        for tmp, _ in temps:
            _remove_quietly(tmp)
        for _, backup in backups:
            if backup is not None and all(backup != kept for _, kept in left):
                _remove_quietly(backup)
        if left:
            kept = "、".join(f"{p.name} → {b}" for p, b in left)
            raise OSError(errno.EIO, f"書き出しに失敗し、前の中身に戻せませんでした。前の中身は控えに残っています（{kept}）",
                          str(left[0][0])) from exc
        raise
    for _, backup in backups:
        if backup is not None:
            _remove_quietly(backup)


def _current_umask() -> int:
    """いまの umask を読む（読むには一度設定するしかないので、すぐ元に戻す）。"""
    mask = os.umask(0)
    os.umask(mask)
    return mask


def write_atomic(path: Union[str, Path], write, encoding: Optional[str] = "utf-8") -> None:
    """write(ファイル) で中身を書き、書き終えてから path に置き換える（encoding=None なら bytes で書く）。"""
    path = Path(path)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.name}.", suffix=".tmp")
    try:
        mode = "w" if encoding else "wb"
        with os.fdopen(fd, mode, encoding=encoding, newline="" if encoding else None) as f:
            write(f)
            f.flush()
            os.fsync(f.fileno())
        # 一時ファイルは 0600 で作られるので、ふつうに作ったファイルと同じ権限（umask に従う）に戻す
        os.chmod(tmp, 0o666 & ~_current_umask())
        os.replace(tmp, str(path))
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
