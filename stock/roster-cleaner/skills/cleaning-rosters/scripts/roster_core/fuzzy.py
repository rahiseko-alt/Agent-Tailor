"""似ている文字の組を速く探す（difflib の ratio を使う）。

すべての組を比べると行数の2乗の時間がかかるので、2文字の並び（bigram）を1つ以上共有する組だけを比べ、
さらに difflib の上限の見積もり（real_quick_ratio・quick_ratio）で外れる組を先に落とす。
"""
from collections import defaultdict
from difflib import SequenceMatcher


def grams(s):
    p = "\x02" + s + "\x03"
    return {p[i:i + 2] for i in range(len(p) - 1)}


def similarity(a, b):
    return SequenceMatcher(None, a, b, autojunk=False).ratio()


def _passes(a, b, threshold):
    la, lb = len(a), len(b)
    if not la or not lb or 2.0 * min(la, lb) / (la + lb) < threshold:
        return None
    sm = SequenceMatcher(None, a, b, autojunk=False)
    if sm.real_quick_ratio() < threshold or sm.quick_ratio() < threshold:
        return None
    r = sm.ratio()
    return r if r >= threshold else None


class FuzzyIndex:
    """文字の一覧を持ち、似ているものを探す。items は (目印, 文字) の並び。"""

    def __init__(self, items):
        self.items = list(items)
        self.index = defaultdict(list)
        for n, (_, s) in enumerate(self.items):
            for g in grams(s):
                self.index[g].append(n)

    def search(self, s, threshold):
        """s と似ているもの (番号, 目印, 似ている度合い) を返す。"""
        cands = set()
        for g in grams(s):
            cands.update(self.index.get(g, ()))
        out = []
        for n in sorted(cands):
            tag, t = self.items[n]
            r = _passes(s, t, threshold)
            if r is not None:
                out.append((n, tag, r))
        return out

    def pairs(self, threshold):
        """一覧の中で似ている組 (番号i, 番号j, 度合い)（i < j）を返す。"""
        for i, (_, s) in enumerate(self.items):
            cands = set()
            for g in grams(s):
                for j in self.index[g]:
                    if j > i:
                        cands.add(j)
            for j in sorted(cands):
                r = _passes(s, self.items[j][1], threshold)
                if r is not None:
                    yield i, j, r
