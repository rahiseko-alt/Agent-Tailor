"""似ている文字の組を速く探す（difflib の ratio を使う）。

すべての組を比べると行数の2乗の時間がかかるので、文字の並びを共有する組だけを比べ、
さらに difflib の上限の見積もり（real_quick_ratio・quick_ratio）で外れる組を先に落とす。

絞り込みで度合いを満たす組を落とさないことの裏付け:
  ratio = 2M/(la+lb)（M は一致した文字の数）。頭と終わりの印を付けた2文字の並び（bigram）を1つも共有しないなら、
  一致は1文字ずつばらばらで（2文字続けて一致すれば bigram を共有する）、続く一致の間には少なくとも1文字の不一致があり、
  頭どうし・終わりどうしも一致しない。よって不一致は M+1 文字以上、la+lb >= 3M+1、ratio <= 2M/(3M+1) < 2/3。
  だから度合いが 2/3 以上なら bigram の共有で絞ってよい。2/3 未満のときは、1文字（unigram）を共有する組で絞る
  （1文字も共有しなければ M=0 で ratio=0 なので、落とす組は無い）。
"""
from collections import defaultdict
from difflib import SequenceMatcher


BIGRAM_SAFE = 2.0 / 3.0


def grams(s):
    p = "\x02" + s + "\x03"
    return {p[i:i + 2] for i in range(len(p) - 1)}


def chars(s):
    return set(s)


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
        self._indexes = {}

    def _pick(self, threshold):
        """度合いに合う絞り方 (文字の並びの取り出し方, 索引) を返す。"""
        split = grams if threshold >= BIGRAM_SAFE else chars
        if split not in self._indexes:
            index = defaultdict(list)
            for n, (_, s) in enumerate(self.items):
                for g in split(s):
                    index[g].append(n)
            self._indexes[split] = index
        return split, self._indexes[split]

    def search(self, s, threshold):
        """s と似ているもの (番号, 目印, 似ている度合い) を返す。"""
        split, index = self._pick(threshold)
        cands = set()
        for g in split(s):
            cands.update(index.get(g, ()))
        out = []
        for n in sorted(cands):
            tag, t = self.items[n]
            r = _passes(s, t, threshold)
            if r is not None:
                out.append((n, tag, r))
        return out

    def pairs(self, threshold):
        """一覧の中で似ている組 (番号i, 番号j, 度合い)（i < j）を返す。"""
        split, index = self._pick(threshold)
        for i, (_, s) in enumerate(self.items):
            cands = set()
            for g in split(s):
                for j in index[g]:
                    if j > i:
                        cands.add(j)
            for j in sorted(cands):
                r = _passes(s, self.items[j][1], threshold)
                if r is not None:
                    yield i, j, r
