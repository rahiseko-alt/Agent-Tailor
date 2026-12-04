"""列の種類ごとの表記ゆれの直し方。

どの直し方も Result を返す:
  value   表に書く値（整えた書き方）
  key     重複探し・突き合わせで比べるための値（違いを無視した形）
  changes 何を直したか（変更記録に書く。直していなければ空）
  issue   自信を持って直せなかった理由（要確認の一覧に書く。直せたなら None）

自信が無いとき（日本の電話番号の形に合わない、など）は、元の値をそのまま残す。
"""
import json
import os
import re
import unicodedata

# ---- 列の種類 ---------------------------------------------------------------

TYPE_LABELS = {
    "name": "氏名",
    "company": "社名",
    "phone": "電話",
    "postal": "郵便番号",
    "email": "メール",
    "address": "住所",
    "kana": "カナ",
    "id": "番号",
    "text": "文字",
    "keep": "そのまま",
}

TYPE_ALIASES = {
    "name": "name", "氏名": "name", "名前": "name", "人名": "name",
    "company": "company", "社名": "company", "会社名": "company", "法人名": "company", "団体名": "company",
    "phone": "phone", "電話": "phone", "電話番号": "phone", "tel": "phone", "fax": "phone",
    "postal": "postal", "郵便番号": "postal", "〒": "postal", "zip": "postal",
    "email": "email", "メール": "email", "メールアドレス": "email", "mail": "email",
    "address": "address", "住所": "address",
    "kana": "kana", "カナ": "kana", "フリガナ": "kana", "ふりがな": "kana", "かな": "kana",
    "id": "id", "番号": "id", "コード": "id",
    "text": "text", "文字": "text", "その他": "text",
    "keep": "keep", "そのまま": "keep", "変えない": "keep",
}


def resolve_type(word):
    t = TYPE_ALIASES.get(word.strip()) or TYPE_ALIASES.get(word.strip().lower())
    if t is None:
        raise ValueError(word)
    return t


class Options:
    """直し方の選び方。

    space:          'full' = 日本語どうしの間の空白を全角にする / 'half' = 半角にする
    kana:           'auto' = 見出しにひらがながあればひらがな、無ければカタカナ / 'katakana' / 'hiragana' / 'keep'
    address_style:  'keep' = 丁目・番地の書き方はそのまま / 'hyphen' = 「1-2-3」の形にそろえる
    """

    def __init__(self, space="full", kana="auto", address_style="keep"):
        self.space = space
        self.kana = kana
        self.address_style = address_style


class Result:
    __slots__ = ("value", "key", "changes", "issue")

    def __init__(self, value, key, changes=None, issue=None):
        self.value = value
        self.key = key
        self.changes = changes or []
        self.issue = issue

    def __repr__(self):
        return "Result(%r, key=%r, changes=%r, issue=%r)" % (self.value, self.key, self.changes, self.issue)


# 変更記録に書く「直した内容」
L_WIDTH = "文字の幅をそろえた（全角英数・記号→半角、半角カナ→全角）"
L_TRIM = "前後の空白を消した"
L_SPACE = "空白を整えた"
L_LEGAL = "法人の種類の略記を正式な書き方にした（例: (株)→株式会社）"
L_PHONE = "電話番号をハイフン区切りにそろえた"
L_PHONE_INTL = "+81 の番号を国内の書き方にした"
L_ZERO = "先頭の0を補った"
L_POSTAL = "郵便番号を「123-4567」の形にそろえた"
L_EMAIL_SPACE = "メールアドレスの中や前後の空白を消した"
L_EMAIL_MAILTO = "先頭の mailto: を外した"
L_EMAIL_DOMAIN = "メールアドレスの@より後ろを小文字にそろえた"
L_DASH = "数字の間の線をハイフン（-）にそろえた"
L_CHOME = "丁目・番・号の前の漢数字を数字にした"
L_ADDR_HYPHEN = "丁目・番地・号を「1-2-3」の形にした"
L_TO_KATA = "ひらがなをカタカナにした"
L_TO_HIRA = "カタカナをひらがなにした"

# ---- 共通の部品 -------------------------------------------------------------

# 互換漢字（例: 﨑 以外の U+F900〜U+FAFF）は NFKC で別の字に置き換わり、人名・地名の字形が変わるので守る
_COMPAT = re.compile("([\uf900-\ufaff\U0002f800-\U0002fa1f]+)")
_WS = re.compile(r"\s+")
_NONWS = re.compile(r"\S+")
_DASHES = "‐‑‒–—―−ー﹣－-"
_DASH_CLASS = "[" + re.escape(_DASHES) + "]"


def nfkc(s):
    parts = _COMPAT.split(s)
    return "".join(p if i % 2 else unicodedata.normalize("NFKC", p) for i, p in enumerate(parts))


def width(s):
    """空白以外の文字だけを NFKC で整える（空白の扱いは tidy_spaces に任せる）。"""
    return _NONWS.sub(lambda m: nfkc(m.group(0)), s)


def nows(s):
    return _WS.sub("", s)


def tidy_spaces(s, style="full"):
    """前後の空白を消し、続いた空白を1つにする。日本語どうしの間は style に従い全角か半角にする。"""
    s = s.strip()

    def rep(m):
        a, b = s[m.start() - 1], s[m.end()]
        if style == "full" and not a.isascii() and not b.isascii():
            return "\u3000"
        return " "

    return _WS.sub(rep, s)


def loose_key(s):
    return nows(nfkc(s)).casefold()


# 比べるときだけ同じ字と見る異体字（表に書く値は変えない）。人名・社名でよくある書き分け
_ITAIJI = str.maketrans({
    "髙": "高", "﨑": "崎", "嵜": "崎", "邊": "辺", "邉": "辺", "澤": "沢", "濱": "浜", "濵": "浜",
    "廣": "広", "國": "国", "櫻": "桜", "德": "徳", "槇": "槙", "冨": "富", "齋": "斎", "齊": "斉",
    "藏": "蔵", "惠": "恵", "條": "条", "瀨": "瀬", "眞": "真", "實": "実", "壽": "寿", "與": "与",
    "淺": "浅", "龜": "亀", "黑": "黒", "曾": "曽", "穗": "穂", "埜": "野",
})


def itaiji(s):
    return s.translate(_ITAIJI)


class _Steps:
    """値を順に直し、変わった段階の名前を記録する。"""

    def __init__(self, value):
        self.value = value
        self.changes = []

    def apply(self, func, label):
        new = func(self.value)
        if new != self.value:
            self.value = new
            if label not in self.changes:
                self.changes.append(label)
        return self


def _unsure(original, reason, key=None):
    return Result(original, key if key is not None else loose_key(original), [], reason)


# ---- 氏名 -------------------------------------------------------------------

_HONORIFIC = re.compile(r"\s*(様|殿|さん|御中|先生)$")


def norm_name(s, opt):
    st = _Steps(s).apply(width, L_WIDTH).apply(lambda v: tidy_spaces(v, opt.space), L_SPACE)
    key = itaiji(_HONORIFIC.sub("", nows(st.value))).casefold()
    return Result(st.value, key, st.changes)


# ---- 社名 -------------------------------------------------------------------

LEGAL_FORMS = [
    ("一社", "一般社団法人"), ("公社", "公益社団法人"), ("一財", "一般財団法人"), ("公財", "公益財団法人"),
    ("医社", "医療法人社団"), ("医財", "医療法人財団"), ("社福", "社会福祉法人"), ("特非", "特定非営利活動法人"),
    ("株", "株式会社"), ("有", "有限会社"), ("合", "合同会社"), ("資", "合資会社"), ("名", "合名会社"),
    ("医", "医療法人"), ("福", "社会福祉法人"), ("学", "学校法人"), ("宗", "宗教法人"), ("独", "独立行政法人"),
]
_LEGAL_MAP = dict(LEGAL_FORMS)
_ABBR = re.compile(r"\(\s*(%s)\s*\)" % "|".join(a for a, _ in LEGAL_FORMS))
_FULL_FORMS = sorted({f for _, f in LEGAL_FORMS} | {"NPO法人"}, key=len, reverse=True)
_FULL_ALT = "|".join(_FULL_FORMS)
_SPACE_AFTER_FORM = re.compile(r"(%s)\s+(?=[^\x00-\x7f])" % _FULL_ALT)
_SPACE_BEFORE_FORM = re.compile(r"(?<=[^\x00-\x7f])\s+(%s)" % _FULL_ALT)
_FULL_RE = re.compile(_FULL_ALT)
_PUNCT = re.compile(r"[\s・･.,、。'\"\-]")


def _expand_legal(v):
    return _ABBR.sub(lambda m: _LEGAL_MAP[m.group(1)], v)


def _join_legal(v):
    v = _SPACE_AFTER_FORM.sub(r"\1", v)
    return _SPACE_BEFORE_FORM.sub(r"\1", v)


def company_key(v):
    k = _FULL_RE.sub("", _expand_legal(nfkc(v)))
    k = _HONORIFIC.sub("", k.strip())
    k = itaiji(_PUNCT.sub("", k)).casefold()
    return k or loose_key(v)


def norm_company(s, opt):
    st = (_Steps(s).apply(width, L_WIDTH).apply(_expand_legal, L_LEGAL)
          .apply(_join_legal, L_SPACE).apply(lambda v: tidy_spaces(v, opt.space), L_SPACE))
    return Result(st.value, company_key(st.value), st.changes)


# ---- 電話 -------------------------------------------------------------------

def _load_phone_formats():
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "jp_phone_formats.json")
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    return [(re.compile(x["leading"]), re.compile(x["pattern"]), x["format"]) for x in doc["formats"]]


PHONE_FORMATS = _load_phone_formats()
_PHONE_LABEL = re.compile(r"^(?:tel|電話番号|電話)\s*[.:：]?\s*", re.I)
_PHONE_CHARS = re.compile(r"^\+?[\d\s\-().]+$")


def format_national(nat):
    """先頭の0を除いた国内の番号を、日本の区切り方（libphonenumber の書式）でハイフン区切りにする。合わなければ None。"""
    if nat.startswith("10"):
        return None  # 010 は国際電話の頭の番号で、国内の番号ではない
    for leading, pattern, fmt in PHONE_FORMATS:
        if leading.match(nat):
            m = pattern.fullmatch(nat)
            if m:
                return m.expand(fmt)
    return None


def norm_phone(s, opt):
    if not s.strip():
        return Result(s, "")
    t = re.sub(_DASH_CLASS, "-", nfkc(s).strip())
    t = _PHONE_LABEL.sub("", t)
    digits = re.sub(r"\D", "", t)
    if not _PHONE_CHARS.match(t):
        return _unsure(s, "番号以外の文字（内線・複数の番号・FAX の印など）があるため、元のままにしました", digits or None)
    changes = [L_PHONE]
    issue = None
    if t.startswith("+"):
        if not digits.startswith("81"):
            return _unsure(s, "日本（+81）以外の番号のため、元のままにしました", digits)
        nat = digits[2:]
        if nat.startswith("0"):
            nat = nat[1:]
        changes.append(L_PHONE_INTL)
    elif digits.startswith("00"):
        return _unsure(s, "00 で始まる番号のため、元のままにしました", digits)
    elif digits.startswith("0"):
        nat = digits[1:]
    elif len(digits) in (9, 10) and format_national(digits):
        nat = digits
        changes.append(L_ZERO)
        issue = "先頭の0が抜けていたので補いました（Excel で数字として扱われた可能性があります）。合っているか確かめてください"
    else:
        return _unsure(s, "桁数が日本の電話番号に合わないため、元のままにしました", digits)
    formatted = format_national(nat)
    if formatted is None:
        return _unsure(s, "日本の電話番号の形に合わないため、元のままにしました", digits)
    value = "0" + formatted
    if value == s:
        return Result(s, "0" + nat)
    if value == s.strip():
        changes = [L_TRIM]
    return Result(value, "0" + nat, changes, issue)


# ---- 郵便番号 ---------------------------------------------------------------

def norm_postal(s, opt):
    if not s.strip():
        return Result(s, "")
    t = re.sub(_DASH_CLASS, "-", nfkc(s).strip())
    t = re.sub(r"^(?:〒|郵便番号)\s*[:：]?\s*", "", t)
    m = re.fullmatch(r"(\d{3})\s*-?\s*(\d{4})", t)
    if m:
        value = "%s-%s" % m.groups()
        label = [] if value == s else [L_TRIM] if value == s.strip() else [L_POSTAL]
        return Result(value, value.replace("-", ""), label)
    if re.fullmatch(r"\d{6}", t):
        value = "0%s-%s" % (t[:2], t[2:])
        return Result(value, value.replace("-", ""), [L_POSTAL, L_ZERO],
                      "6桁だったので先頭に0を補いました（Excel で数字として扱われた可能性があります）。合っているか確かめてください")
    digits = re.sub(r"\D", "", t)
    return _unsure(s, "7桁の郵便番号の形に合わないため、元のままにしました", digits or None)


# ---- メール -----------------------------------------------------------------

_DOMAIN = re.compile(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+")
_LOCAL = re.compile(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+")


def norm_email(s, opt):
    if not s.strip():
        return Result(s, "")
    st = _Steps(s).apply(width, L_WIDTH).apply(nows, L_EMAIL_SPACE)
    st.apply(lambda v: re.sub(r"^mailto:", "", v, flags=re.I), L_EMAIL_MAILTO)
    v = st.value
    if v.count("@") != 1:
        return _unsure(s, "@ が1つではないため、メールアドレスとして直せませんでした（元のまま）", v.lower())
    local, domain = v.split("@")
    if not _LOCAL.fullmatch(local) or not _DOMAIN.fullmatch(domain.lower()):
        return _unsure(s, "メールアドレスの形になっていないため、元のままにしました（例: , が . になっていないか）", v.lower())
    st.apply(lambda x: local + "@" + domain.lower(), L_EMAIL_DOMAIN)
    return Result(st.value, st.value.lower(), st.changes)


# ---- 住所 -------------------------------------------------------------------

PREFECTURES = (
    "北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 "
    "新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 "
    "奈良県 和歌山県 鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 "
    "熊本県 大分県 宮崎県 鹿児島県 沖縄県"
).split()
_PREF_RE = re.compile("^(?:%s)" % "|".join(PREFECTURES))
_KNUM = "〇一二三四五六七八九十百千"
_KDIGIT = {c: i for i, c in enumerate("〇一二三四五六七八九")}


def kanji_to_int(s):
    """漢数字（三・十二・二十三・百五・二〇 など）を数に直す。読めなければ None。"""
    if s and all(c in _KDIGIT for c in s):
        return int("".join(str(_KDIGIT[c]) for c in s))
    total, cur = 0, 0
    for c in s:
        if c in _KDIGIT:
            cur = cur * 10 + _KDIGIT[c] if cur else _KDIGIT[c]
        elif c in "十百千":
            unit = {"十": 10, "百": 100, "千": 1000}[c]
            total += (cur or 1) * unit
            cur = 0
        else:
            return None
    return total + cur


def _knum(m):
    n = kanji_to_int(m.group(1))
    return m.group(0) if n is None else str(n) + m.group(2)


def _addr_dash(v):
    return re.sub(r"(?<=\d)\s*%s\s*(?=\d)" % _DASH_CLASS, "-", v)


def _addr_kanji(v):
    # 「三丁目」はいつも、番・号はその直前が「〇丁目」「〇番」のときだけ直す（一番町・麻布十番 などの地名を守る）
    v = re.sub(r"([%s]+)(丁目)" % _KNUM, _knum, v)
    v = re.sub(r"(?<=\d丁目)([%s]+)(番地|番)" % _KNUM, _knum, v)
    v = re.sub(r"(?<=\d番地)([%s]+)(号)" % _KNUM, _knum, v)
    v = re.sub(r"(?<=\d番)([%s]+)(号)" % _KNUM, _knum, v)
    return v


def _addr_hyphen(v):
    # 3つ目の数字の後が「階」「F」なら階数なので、つなげない（例: 1丁目2番地3階）
    v = re.sub(r"(\d+)丁目(\d+)番地?(\d+)(?:号|(?![\d階fF号]))", r"\1-\2-\3", v)
    v = re.sub(r"(\d+)丁目(\d+)(?:番地|番(?!地))(?!\d)", r"\1-\2", v)
    v = re.sub(r"(\d+)丁目-?(?=\d)", r"\1-", v)
    v = re.sub(r"(\d+)番地?(\d+)号", r"\1-\2", v)
    v = re.sub(r"(\d+)番地の(\d+)", r"\1-\2", v)
    v = re.sub(r"(\d+)番地(\d+)(?![\d階fF])", r"\1-\2", v)  # 1番地1（3階 などの階数はつながない）
    v = re.sub(r"(?<=\d)の(?=\d)", "-", v)
    return v


def address_key(v):
    k = _addr_hyphen(_addr_kanji(_addr_dash(width(v))))
    k = re.sub(r"^〒?\s*\d{3}-?\d{4}\s*", "", k)
    k = re.sub(r"(?<=\d)(?:番地|番|号)(?=$|\s)", "", k)
    k = _PREF_RE.sub("", nows(k))
    # 霞が関・霞ヶ関・霞ケ関 のような書き分けを同じに見る
    k = re.sub(r"(?<=[\u4e00-\u9fff])[ヶケがガヵ](?=[\u4e00-\u9fff])", "ケ", k)
    return k.casefold()


def norm_address(s, opt):
    st = (_Steps(s).apply(width, L_WIDTH).apply(_addr_dash, L_DASH).apply(_addr_kanji, L_CHOME)
          .apply(lambda v: tidy_spaces(v, opt.space), L_SPACE))
    if opt.address_style == "hyphen":
        st.apply(_addr_hyphen, L_ADDR_HYPHEN)
    return Result(st.value, address_key(st.value), st.changes)


# ---- カナ -------------------------------------------------------------------

def to_katakana(s):
    out = []
    for ch in s:
        o = ord(ch)
        if 0x3041 <= o <= 0x3096 or 0x309D <= o <= 0x309E:
            out.append(chr(o + 0x60))
        else:
            out.append(ch)
    return "".join(out)


def to_hiragana(s):
    out = []
    for ch in s:
        o = ord(ch)
        if 0x30A1 <= o <= 0x30F6 or 0x30FD <= o <= 0x30FE:
            out.append(chr(o - 0x60))
        else:
            out.append(ch)
    return "".join(out)


def kana_style(opt, header):
    if opt.kana != "auto":
        return opt.kana
    return "hiragana" if re.search("[\u3041-\u3096]", header or "") else "katakana"


def norm_kana(s, opt, header=""):
    st = _Steps(s).apply(width, L_WIDTH)
    style = kana_style(opt, header)
    if style == "katakana":
        st.apply(to_katakana, L_TO_KATA)
    elif style == "hiragana":
        st.apply(to_hiragana, L_TO_HIRA)
    st.apply(lambda v: tidy_spaces(v, opt.space), L_SPACE)
    return Result(st.value, nows(to_katakana(st.value)).casefold(), st.changes)


# ---- 番号・文字・そのまま ---------------------------------------------------

def norm_id(s, opt):
    st = _Steps(s).apply(width, L_WIDTH)
    st.apply(lambda v: re.sub(r"(?<=[0-9A-Za-z])%s(?=[0-9A-Za-z])" % _DASH_CLASS, "-", v), L_DASH)
    st.apply(lambda v: tidy_spaces(v, "half"), L_SPACE)
    # 番号は書いてあるとおりに比べる。そろえるのは幅（全角半角）・横棒の種類・前後の空白・続いた空白だけ。
    # ABC123 と abc123、AB 123 と AB123、AB-123 と AB123 は別の番号として比べ、
    # 重複探し・突き合わせで「要確認」として知らせる（id_loose）
    return Result(st.value, st.value, st.changes)


def norm_text(s, opt):
    st = _Steps(s).apply(width, L_WIDTH).apply(lambda v: tidy_spaces(v, opt.space), L_SPACE)
    return Result(st.value, nows(st.value).casefold(), st.changes)


def norm_keep(s, opt):
    return Result(s, loose_key(s))


ID_CASE_NOTE = "大文字小文字だけが違う（同じ番号か別の番号か、要確認）"
ID_SPACE_NOTE = "空白・ハイフンの有無だけが違う（同じ番号か別の番号か、要確認）"
_ID_SEPARATORS = re.compile(r"[\s\-]")


def id_loose(key):
    """番号の比べる形から、大文字小文字・空白・ハイフンの違いを除いた形（知らせを出すためだけに使う）。"""
    return _ID_SEPARATORS.sub("", key).casefold()


def default_kind(header):
    """種類が指定されていない列の比べ方。見出しが番号らしければ番号として（大文字小文字・空白・ハイフンを区別して）比べる。"""
    return "id" if guess_type(header or "") == "id" else "text"


_FUNCS = {
    "name": norm_name, "company": norm_company, "phone": norm_phone, "postal": norm_postal,
    "email": norm_email, "address": norm_address, "id": norm_id, "text": norm_text, "keep": norm_keep,
}


def normalize(kind, value, opt=None, header=""):
    """列の種類 kind に合わせて value を直す。"""
    opt = opt or Options()
    if kind == "kana":
        return norm_kana(value, opt, header)
    return _FUNCS[kind](value, opt)


# ---- 見出しから列の種類を推し量る -------------------------------------------

_GUESS = [
    ("kana", ("フリガナ", "ふりがな", "カナ", "かな", "よみ", "ヨミ", "読み")),
    ("postal", ("郵便", "〒", "zip", "postal")),
    ("email", ("メール", "mail")),
    ("phone", ("電話", "tel", "携帯", "fax", "ファックス", "ファクス", "phone", "mobile")),
    ("address", ("住所", "所在地", "address", "番地")),
    ("id", ("番号", "コード", "品番")),
    ("company", ("会社", "社名", "法人", "企業", "団体", "取引先", "屋号", "勤務先", "company")),
    ("name", ("氏名", "名前", "担当者", "代表者", "name")),
]
# 英字の id・cd・code が、前後を英字以外で区切られて出てくる見出し（会員ID・商品CD・customer_id・Item Code）。
# valid・paid・barcode のように英単語の一部なら番号としない。
_ID_TOKEN = re.compile(r"(?<![a-z])(id|cd|code)(?![a-z])")
_ID_EXACT = ("id", "no", "no.", "コード", "番号")
_NOT_PERSON = ("部署", "商品", "品名", "店名", "支店", "役職", "件名", "地名")


def guess_type(header, samples=()):
    h = nfkc(header).lower()
    if h in ("姓", "名", "せい", "めい"):
        return "name"
    for kind, words in _GUESS:
        if kind == "id" and _ID_TOKEN.search(h):
            return "id"
        if any(w.lower() in h for w in words):
            return kind
    if h in _ID_EXACT or h.endswith((" id", "_id")):
        return "id"
    if h.endswith("名") and not any(w in h for w in _NOT_PERSON):
        return "name"  # 会員名・顧客名・宛名 など
    vals = [nfkc(v).strip() for v in samples if v.strip()]
    if vals:
        def share(pattern):
            return sum(1 for v in vals if re.fullmatch(pattern, v)) / len(vals)
        if share(r"[^@\s]+@[^@\s]+") >= 0.8:
            return "email"
        if share(r"〒?\s*\d{3}-?\d{4}") >= 0.8:
            return "postal"
        if share(r"\+?[\d\-() ]{10,16}") >= 0.8:
            return "phone"
    return None
