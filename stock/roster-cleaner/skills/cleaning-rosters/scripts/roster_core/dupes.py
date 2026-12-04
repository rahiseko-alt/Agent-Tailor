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
FUZZY_MAX_ROWS = 20000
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


def find_duplicates(table, types, rules, opt, block=None):
    """重複の候補のグループを返す。

    types: 列の番号 → 種類（無い列は「文字」として比べる）
    rules: Rule の並び
    block: 似ている比べを、この列の値が同じ行どうしだけに絞る（列名の並び）
    戻り値: [{"rows": [行番号…], "strength": グループで一番強い確からしさ（高|中|低）,
              "reasons": {行番号: [理由…]}, "row_strength": {行番号: その行の確からしさ}}]
    """
    rows = [(n, r) for n, r in table.data() if not is_blank(r)]
    by_num = dict(rows)
    cache = {}

    def result(rownum, row, idx):
        k = (rownum, idx)
        if k not in cache:
            kind = types.get(idx) or default_kind(table.header[idx])
            cache[k] = normalize(kind, cell(row, idx), opt, table.header[idx])
        return cache[k]

    def key(rownum, row, idx):
        return result(rownum, row, idx).key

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

    def keys_of(rownum, row, idxs):
        parts = [key(rownum, row, i) for i in idxs]
        return None if any(p == "" for p in parts) else parts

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
        blocks = OrderedDict()
        for n, r in rows:
            k = keys_of(n, r, idxs)
            if k is None:
                continue
            b = tuple(key(n, r, i) for i in block_idx)
            if block_idx and any(x == "" for x in b):
                continue
            blocks.setdefault(b, []).append((n, " ".join(k)))
        for items in blocks.values():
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
