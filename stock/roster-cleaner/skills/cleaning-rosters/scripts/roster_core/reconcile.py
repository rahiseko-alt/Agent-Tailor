"""2つの表を突き合わせる（両方にある／Aだけ／Bだけ／値が違う）。"""
from collections import OrderedDict

from . import RosterError
from .csvio import cell, is_blank
from .fuzzy import FuzzyIndex
from .normalize import ID_CASE_NOTE, ID_SPACE_NOTE, default_kind, id_loose, normalize

S_SAME = "両方にある"
S_DIFF = "値が違う"
S_MULTI = "同じ相手が複数（要確認）"
S_BLANK = "突き合わせ不可（空欄）"
DEFAULT_HINT = 0.8
# 片方だけの行どうしの「似ている」の書き添えで比べる組の数の上限（A だけの行数 × B だけの行数）。
# 総当たりに近く、100万組でおよそ8秒かかる。超えたら書き添えを省き、知らせる。match に --hint-max-pairs で変える（0 で上限なし）
HINT_MAX_PAIRS = 1_000_000


def only(label):
    return "%sだけ" % label


class _Side:
    def __init__(self, table, label, cols_a, pairs, types_a):
        self.table = table
        self.label = label
        self.idx = {}
        for name in cols_a:
            target = pairs.get(name, name)
            try:
                self.idx[name] = table.find_col(target)
            except RosterError:
                self.idx[name] = None
        self.types = {}
        for name, kind in types_a.items():
            if self.idx.get(name) is not None:
                self.types[self.idx[name]] = kind
        self.rows = OrderedDict((n, r) for n, r in table.data() if not is_blank(r))

    def result(self, row, name, opt):
        i = self.idx[name]
        kind = self.types.get(i) or default_kind(self.table.header[i])
        return normalize(kind, cell(row, i), opt, self.table.header[i])

    def key(self, row, name, opt):
        return self.result(row, name, opt).key

    def value(self, row, name):
        i = self.idx.get(name)
        return "" if i is None else cell(row, i)


def reconcile(ta, tb, key_cols, types_a, pairs, compare, opt, label_a="A", label_b="B", hint=DEFAULT_HINT,
              hint_max_pairs=HINT_MAX_PAIRS):
    """突き合わせの結果（書き出す表）と、件数のまとめを返す。

    key_cols: 突き合わせに使う列（A の列名）
    types_a:  A の列名 → 種類
    pairs:    A の列名 → B の列名（名前が違うときだけ）
    compare:  比べる列（A の列名）。None なら両方にある列すべて
    hint:     片方だけの行に、もう片方の似ている行を書き添える度合い（0 で書かない）
    """
    for c in key_cols:
        ta.find_col(c)
        try:
            tb.find_col(pairs.get(c, c))
        except RosterError:
            raise RosterError("%s に突き合わせる列「%s」が見つかりません。%s にある列: %s。"
                              "列の名前が違うときは --pair %s=<%s の列名> で対応を書いてください。"
                              % (label_b, pairs.get(c, c), label_b, "、".join(tb.names), c, label_b))
    a_names = list(ta.names)
    key_cols = [ta.names[ta.find_col(c)] for c in key_cols]
    a = _Side(ta, label_a, a_names, {}, types_a)
    b = _Side(tb, label_b, a_names, pairs, types_a)
    if compare is None:
        compare = [n for n in a_names if n not in key_cols and b.idx.get(n) is not None]
    else:
        compare = [ta.names[ta.find_col(c)] for c in compare]
        for c in compare:
            if b.idx.get(c) is None:
                raise RosterError("%s に比べる列「%s」が見つかりません。--pair で対応を書くか、--compare から外してください。"
                                  % (label_b, pairs.get(c, c)))
    only_a_cols = [n for n in a_names if b.idx.get(n) is None]
    b_mapped = {b.idx[n] for n in a_names if b.idx.get(n) is not None}
    only_b_cols = [n for i, n in enumerate(tb.names) if i not in b_mapped]

    def keys(side, row):
        parts = [side.key(row, c, opt) for c in key_cols]
        return None if any(p == "" for p in parts) else tuple(parts)

    index_a, index_b = OrderedDict(), OrderedDict()
    keys_a, keys_b = {}, {}
    for n, r in a.rows.items():
        k = keys(a, r)
        keys_a[n] = k
        if k is not None:
            index_a.setdefault(k, []).append(n)
    for n, r in b.rows.items():
        k = keys(b, r)
        keys_b[n] = k
        if k is not None:
            index_b.setdefault(k, []).append(n)

    header = ["状態", "%sの行" % label_a, "%sの行" % label_b] + key_cols + ["違う項目", "備考"]
    for c in compare:
        header += ["%s（%s）" % (c, label_a), "%s（%s）" % (c, label_b)]
    out = [header]
    counts = OrderedDict((s, 0) for s in (S_SAME, S_DIFF, only(label_a), only(label_b), S_MULTI, S_BLANK))
    pending_hint = []  # (出力の行の位置, 側, 行番号)

    def line(status, an, bn, note=""):
        ra = a.rows.get(an) if isinstance(an, int) else None
        rb = b.rows.get(bn) if isinstance(bn, int) else None
        diffs = []
        vals = []
        for c in compare:
            va = a.value(ra, c) if ra is not None else ""
            vb = b.value(rb, c) if rb is not None else ""
            if ra is not None and rb is not None and a.key(ra, c, opt) != b.key(rb, c, opt):
                diffs.append(c)
            vals += [va, vb]
        if status == S_SAME and diffs:
            status = S_DIFF
        if ra is not None and rb is not None:
            cased = []
            for c in key_cols + compare:
                if types_a.get(c) == "email" and c not in diffs:
                    va, vb = a.result(ra, c, opt).value, b.result(rb, c, opt).value
                    if va != vb and va.lower() == vb.lower():
                        cased.append(c)
            if cased:
                extra = "メールの大文字小文字だけが違う（%s）" % "、".join(cased)
                note = (note + "／" if note else "") + extra
        src = (a, ra) if ra is not None else (b, rb)
        kv = [src[0].value(src[1], c) for c in key_cols] if src[1] is not None else ["" for _ in key_cols]
        fmt = lambda x: "、".join(str(i) for i in x) if isinstance(x, list) else ("" if x is None else str(x))
        out.append([status, fmt(an), fmt(bn)] + kv + ["、".join(diffs), note] + vals)
        counts[status] += 1

    for n in a.rows:
        k = keys_a[n]
        if k is None:
            line(S_BLANK, n, None, "突き合わせる列（%s）に空欄があります" % "＋".join(key_cols))
            continue
        am, bm = index_a[k], index_b.get(k, [])
        if len(am) == 1 and len(bm) == 1:
            line(S_SAME, n, bm[0])
        elif bm:
            line(S_MULTI, n, bm, "同じ %s の行が %s に%d行、%s に%d行あります"
                 % ("＋".join(key_cols), label_a, len(am), label_b, len(bm)))
        else:
            note = "%s の中に同じ %s の行が%d行あります" % (label_a, "＋".join(key_cols), len(am)) if len(am) > 1 else ""
            line(only(label_a), n, None, note)
            pending_hint.append((len(out) - 1, "a", n))
    for n in b.rows:
        k = keys_b[n]
        if k is None:
            line(S_BLANK, None, n, "突き合わせる列（%s）に空欄があります" % "＋".join(key_cols))
            continue
        if k in index_a:
            continue
        bm = index_b[k]
        note = "%s の中に同じ %s の行が%d行あります" % (label_b, "＋".join(key_cols), len(bm)) if len(bm) > 1 else ""
        line(only(label_b), None, n, note)
        pending_hint.append((len(out) - 1, "b", n))

    ids = [(types_a.get(c) or default_kind(ta.header[ta.find_col(c)])) == "id" for c in key_cols]
    _add_case_hints(out, header.index("備考"), pending_hint, keys_a, keys_b, label_a, label_b, key_cols, ids)
    n_a = sum(1 for _, side, _ in pending_hint if side == "a")
    hint_pairs = n_a * (len(pending_hint) - n_a)
    hint_skipped = bool(hint and hint_max_pairs and hint_pairs > hint_max_pairs)
    if hint and not hint_skipped:
        _add_hints(out, header.index("備考"), pending_hint, keys_a, keys_b, label_a, label_b, hint)

    summary = {"counts": counts, "compare": compare, "only_a_cols": only_a_cols, "only_b_cols": only_b_cols,
               "key_cols": key_cols, "hint_skipped": hint_skipped, "hint_pairs": hint_pairs}
    return out, summary


def _add_hints(out, note_col, pending, keys_a, keys_b, label_a, label_b, threshold):
    """片方だけの行に、もう片方だけの行のうち似ているものを書き添える（同じ相手の書き間違いを見つけやすくする）。"""
    a_only = [(n, " ".join(keys_a[n])) for pos, side, n in pending if side == "a"]
    b_only = [(n, " ".join(keys_b[n])) for pos, side, n in pending if side == "b"]
    if not a_only or not b_only:
        return
    index = {"a": FuzzyIndex(b_only), "b": FuzzyIndex(a_only)}
    for pos, side, n in pending:
        s = " ".join((keys_a if side == "a" else keys_b)[n])
        found = index[side].search(s, threshold)
        if not found:
            continue
        found.sort(key=lambda x: -x[2])
        other = label_b if side == "a" else label_a
        text = "、".join("%sの%d行目と似ています（%d%%）" % (other, tag, int(r * 100)) for _, tag, r in found[:3])
        cur = out[pos][note_col]
        out[pos][note_col] = (cur + "／" if cur else "") + text + "。同じ相手の書き違いかもしれません"


def _add_case_hints(out, note_col, pending, keys_a, keys_b, label_a, label_b, key_cols, ids):
    """片方だけの行のうち、もう片方に大文字小文字だけ（番号の列では空白・ハイフンの有無だけも）が違う相手があるものに
    書き添える（番号は書いてあるとおりに比べるため）。ids: 突き合わせる列ごとに、番号の列か。"""
    def loose(k):
        return tuple(id_loose(p) if q else p.casefold() for p, q in zip(k, ids))

    folded = {"a": {}, "b": {}}  # もう片方の、突き合わせられた行も含むすべての行
    for side, keys in (("a", keys_a), ("b", keys_b)):
        for n, k in keys.items():
            if k is not None:
                folded[side].setdefault(loose(k), []).append(n)
    for pos, side, n in pending:
        k = (keys_a if side == "a" else keys_b)[n]
        other_side, other = ("b", label_b) if side == "a" else ("a", label_a)
        other_keys = keys_b if side == "a" else keys_a
        hits = folded[other_side].get(loose(k))
        if not hits:
            continue
        by_note = OrderedDict()
        for h in hits:
            cased = all(x.casefold() == y.casefold() for x, y in zip(k, other_keys[h]))
            by_note.setdefault(ID_CASE_NOTE if cased else ID_SPACE_NOTE, []).append(h)
        text = "／".join("%sの%s行目と%sの%s" % (other, "、".join(str(h) for h in hs), "＋".join(key_cols), note)
                        for note, hs in by_note.items())
        cur = out[pos][note_col]
        out[pos][note_col] = (cur + "／" if cur else "") + text
