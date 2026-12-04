"""重複の候補を探す。行は決して消さず、候補の組と理由を返す（消すかどうかは利用者が決める）。"""
from collections import OrderedDict, defaultdict

from . import RosterError
from .csvio import cell, is_blank
from .fuzzy import FuzzyIndex
from .normalize import ID_CASE_NOTE, ID_SPACE_NOTE, default_kind, id_loose, normalize

EMAIL_CASE_NOTE = "メールの大文字小文字だけが違う"

DEFAULT_FUZZY = 0.8
# 「似ている」の比べを行う行数の上限（行の組を総当たりに近く比べるので、行が多いと時間がかかる）。
# 「同じ」の比べは、この上限に関係なく全部の行で行う。上げるときは dupes に --fuzzy-max-rows を付ける（0 で上限なし）
# 行数の上限の内でも組の数が多すぎることがあるので、下の FUZZY_MAX_PAIRS（比べる組の数の上限）でも止める
FUZZY_MAX_ROWS = 20000
# 「似ている」の比べで比べる組の数の上限。組の数は、似ている決まりごとに、まとめ（--block の値が同じ行。
# --block が無ければ全部の行で1つ）の中の行数 n から n×(n-1)/2 を出して足したもの（その列が空の行は数えない）。
# 測った時間（架空の名簿で測った。Python は1コアで動く。2026-12-04）:
#   - 最悪に近い名簿（姓が5つ・名も「〜子」「〜郎」だけで、ほとんどの組が似ている）・度合い 0.5:
#     2,000 行（約200万組）で約10秒。「会社名+氏名」を比べると約12秒。同じ名簿・度合い 0.8 なら約3.5秒
#   - よくある名簿（姓50・名50）・度合い 0.8: 2,000 行で約0.6秒。決まり2つ（氏名・会社名＋氏名）の 1,414 行（約200万組）で約1.7秒
#   - 上限が無いと、よくある名簿でも、決まり2つの 5,000 行（約2,500万組）で約21秒、10,000 行で約83秒、
#     氏名だけの 20,000 行（約2億組）で約64秒かかった。--block 都道府県（47 のまとめ）なら 20,000 行（約850万組）で約8秒
# 超えたら「同じ」の比べだけを行い、知らせる。dupes に --fuzzy-max-pairs で変える（0 で上限なし）
FUZZY_MAX_PAIRS = 2_000_000
STRENGTH_ORDER = {"高": 0, "中": 1, "低": 2}


class Rule:
    """重複とみなす決まり。cols は列名の並び。threshold が None なら「同じ」、数なら「似ている」。"""

    def __init__(self, cols, threshold=None):
        self.cols = cols
        self.threshold = threshold

    @property
    def label(self):
        return "＋".join(self.cols)

    def __repr__(self):
        return "Rule(%r, %r)" % (self.cols, self.threshold)


def parse_threshold(text):
    try:
        v = float(text)
    except ValueError:
        raise RosterError("似ている度合い「%s」が数ではありません。0.8 や 80 のように書いてください。" % text)
    if v > 1:
        v = v / 100.0
    if not 0 < v <= 1:
        raise RosterError("似ている度合いは 0 より大きく 1 以下（または 1〜100）で書いてください: %s" % text)
    return v


def parse_rule(text, fuzzy=False):
    """「電話」「氏名+住所」（同じ）や「氏名:0.85」（似ている）を読む。"""
    threshold = None
    body = text
    if fuzzy:
        threshold = DEFAULT_FUZZY
        if ":" in text:
            body, _, th = text.rpartition(":")
            threshold = parse_threshold(th)
    cols = [c.strip() for c in body.replace("＋", "+").split("+") if c.strip()]
    if not cols:
        raise RosterError("比べる列が書かれていません: 「%s」" % text)
    return Rule(cols, threshold)


def default_rules(types_by_name):
    """列の種類から、ふつうに使える決まりを作る。

    - 電話・メールが同じ（確からしさ 高）
    - 人の名簿（氏名の列がある）: 氏名が同じ（中）・似ている（低）。社名の列もあれば「社名＋氏名」が似ている（低）
      同じ会社の別の人は重複ではないので、社名だけでは比べない
    - 会社の一覧（氏名の列が無い）: 社名が同じ（中）・似ている（低）
    """
    rules = [Rule([n]) for n, k in types_by_name.items() if k in ("phone", "email")]
    people = [n for n, k in types_by_name.items() if k == "name"]
    companies = [n for n, k in types_by_name.items() if k == "company"]
    for name in people or companies:
        rules.append(Rule([name]))
        rules.append(Rule([name], DEFAULT_FUZZY))
    if people and companies:
        rules.append(Rule([companies[0], people[0]], DEFAULT_FUZZY))
    return rules


class _Union:
    def __init__(self):
        self.parent = {}

    def find(self, x):
        self.parent.setdefault(x, x)
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[max(ra, rb)] = min(ra, rb)


class _Normalizer:
    """行のセルを列の種類に合わせて整え、比べる形（key）を覚えておく。"""

    def __init__(self, table, types, opt):
        self.table, self.types, self.opt = table, types, opt
        self.cache = {}

    def result(self, rownum, row, idx):
        k = (rownum, idx)
        if k not in self.cache:
            kind = self.types.get(idx) or default_kind(self.table.header[idx])
            self.cache[k] = normalize(kind, cell(row, idx), self.opt, self.table.header[idx])
        return self.cache[k]

    def key(self, rownum, row, idx):
        return self.result(rownum, row, idx).key

    def keys_of(self, rownum, row, idxs):
        parts = [self.key(rownum, row, i) for i in idxs]
        return None if any(p == "" for p in parts) else parts


def _rows(table):
    return [(n, r) for n, r in table.data() if not is_blank(r)]


def _fuzzy_blocks(norm, rows, idxs, block_idx):
    """似ている比べのまとめ {まとめの値: [(行番号, 比べる文字)…]}。比べる列か --block の列が空の行は入れない。"""
    blocks = OrderedDict()
    for n, r in rows:
        k = norm.keys_of(n, r, idxs)
        if k is None:
            continue
        b = tuple(norm.key(n, r, i) for i in block_idx)
        if block_idx and any(x == "" for x in b):
            continue
        blocks.setdefault(b, []).append((n, " ".join(k)))
    return blocks


def fuzzy_pair_count(table, types, rules, opt, block=None):
    """似ている比べで比べる組の数（似ている決まりごと・まとめごとの n×(n-1)/2 の合計）。FUZZY_MAX_PAIRS と比べる。"""
    fuzzy = [r for r in rules if r.threshold is not None]
    if not fuzzy:
        return 0
    rows = _rows(table)
    norm = _Normalizer(table, types, opt)
    block_idx = [table.find_col(c) for c in (block or [])]
    total = 0
    for rule in fuzzy:
        idxs = [table.find_col(c) for c in rule.cols]
        total += sum(len(items) * (len(items) - 1) // 2
                     for items in _fuzzy_blocks(norm, rows, idxs, block_idx).values())
    return total


def find_duplicates(table, types, rules, opt, block=None):
    """重複の候補のグループを返す。

    types: 列の番号 → 種類（無い列は「文字」として比べる）
    rules: Rule の並び
    block: 似ている比べを、この列の値が同じ行どうしだけに絞る（列名の並び）
    戻り値: [{"rows": [行番号…], "strength": グループで一番強い確からしさ（高|中|低）,
              "reasons": {行番号: [理由…]}, "row_strength": {行番号: その行の確からしさ}}]
    """
    rows = _rows(table)
    by_num = dict(rows)
    norm = _Normalizer(table, types, opt)
    result, key, keys_of = norm.result, norm.key, norm.keys_of

    def email_case_only(a, b, idxs):
        """a と b のメールが、@より前の大文字小文字だけ違うか（比べる形は同じで、書いてある値が違う）。"""
        for i in idxs:
            if types.get(i) == "email":
                va, vb = result(a, by_num[a], i).value, result(b, by_num[b], i).value
                if va != vb and va.lower() == vb.lower():
                    return True
        return False

    def is_id(idx):
        return (types.get(idx) or default_kind(table.header[idx])) == "id"

    block_idx = [table.find_col(c) for c in (block or [])]
    uf = _Union()
    pair_info = defaultdict(list)  # (a, b) → [(理由, 強さ)]

    def add(a, b, reason, strength):
        a, b = min(a, b), max(a, b)
        uf.union(a, b)
        if (reason, strength) not in pair_info[(a, b)]:
            pair_info[(a, b)].append((reason, strength))

    for rule in rules:
        idxs = [table.find_col(c) for c in rule.cols]
        strong = len(idxs) >= 2 or any(types.get(i) in ("phone", "email") for i in idxs)
        same_strength = "高" if strong else "中"
        same_reason = "%sが同じ" % rule.label
        if rule.threshold is None:
            same = OrderedDict()
            # 番号の列は大文字小文字・空白・ハイフンを、ほかの列は大文字小文字を無視した形 → {比べる形: 最初の行}
            folded = OrderedDict()
            ids = [is_id(i) for i in idxs]
            for n, r in rows:
                k = keys_of(n, r, idxs)
                if k is not None:
                    same.setdefault(tuple(k), []).append(n)
                    loose = tuple(id_loose(p) if q else p.casefold() for p, q in zip(k, ids))
                    folded.setdefault(loose, OrderedDict()).setdefault(tuple(k), n)
            for members in same.values():
                for other in members[1:]:
                    reason = same_reason
                    if email_case_only(members[0], other, idxs):
                        reason = "%s（%s）" % (same_reason, EMAIL_CASE_NOTE)
                    add(members[0], other, reason, same_strength)
            # 番号の列: 大文字小文字だけ・空白とハイフンの有無だけが違う組は「同じ」とせず、確からしさ 低 の要確認として出す
            for variants in folded.values():
                items = list(variants.items())
                k0, first = items[0]
                for k, other in items[1:]:
                    cased = all(a.casefold() == b.casefold() for a, b in zip(k0, k))
                    add(first, other, "%sの%s" % (rule.label, ID_CASE_NOTE if cased else ID_SPACE_NOTE), "低")
            continue
        for items in _fuzzy_blocks(norm, rows, idxs, block_idx).values():
            fi = FuzzyIndex(items)
            for i, j, ratio in fi.pairs(rule.threshold):
                (a, sa), (b, sb) = items[i], items[j]
                if sa == sb:
                    add(a, b, same_reason, same_strength)
                else:
                    add(a, b, "%sが似ている（%d%%）" % (rule.label, int(ratio * 100)), "低")

    groups = OrderedDict()
    for (a, b), infos in sorted(pair_info.items()):
        g = groups.setdefault(uf.find(a), {"rows": set(), "strength": "低", "reasons": defaultdict(list),
                                           "row_strength": {}})
        g["rows"].update((a, b))
        for reason, st in infos:
            g["reasons"][a].append("%d行目と%s" % (b, reason))
            g["reasons"][b].append("%d行目と%s" % (a, reason))
            for x in (a, b):
                if STRENGTH_ORDER[st] < STRENGTH_ORDER[g["row_strength"].get(x, "低")]:
                    g["row_strength"][x] = st
            if STRENGTH_ORDER[st] < STRENGTH_ORDER[g["strength"]]:
                g["strength"] = st
    result = []
    for g in groups.values():
        rows = sorted(g["rows"])
        reasons = {n: list(OrderedDict.fromkeys(g["reasons"][n])) for n in rows}
        result.append({"rows": rows, "strength": g["strength"], "reasons": reasons,
                       "row_strength": {n: g["row_strength"].get(n, "低") for n in rows}})
    result.sort(key=lambda g: (STRENGTH_ORDER[g["strength"]], g["rows"][0]))
    return result


def duplicate_rows(table, groups):
    """書き出す表（見出し＋行）を作る。元の列はすべてそのまま後ろに付ける。"""
    out = [["グループ", "確からしさ", "行番号", "理由", "判断（残す／消す）"] + list(table.header)]
    by_num = dict(table.data())
    for g, group in enumerate(groups, 1):
        for n in group["rows"]:
            out.append([str(g), group["row_strength"][n], str(n), "／".join(group["reasons"][n]), ""] + list(by_num[n]))
    return out
