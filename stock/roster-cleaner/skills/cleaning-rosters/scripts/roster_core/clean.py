"""表の整理（表記ゆれを直した新しい表・変更記録・要確認の一覧を作る）と、利用者が決めた行を除いた版を作る。"""
from collections import OrderedDict

from . import RosterError
from .csvio import is_blank
from .normalize import TYPE_LABELS, normalize

CHANGE_HEADER = ["行番号", "列", "変更前", "変更後", "直した内容"]
ISSUE_HEADER = ["行番号", "列", "値", "確かめてほしいこと"]


def clean_table(table, types, opt):
    """types（列の番号 → 種類）に従って直す。元の table は変えない。

    戻り値: (新しい行のすべて, 変更記録の行, 要確認の行, 列ごとに直したマスの数)
    """
    new_rows = [list(r) for r in table.rows]
    changes, issues = [], []
    per_col = OrderedDict((table.names[i], 0) for i in types)
    width = len(table.header)
    for rownum, row in table.data():
        if is_blank(row):
            continue
        if len(row) != width:
            issues.append([str(rownum), "", "", "列の数が見出しと違います（見出し %d 列、この行 %d 列）。列がずれていないか確かめてください"
                           % (width, len(row))])
        for idx, kind in types.items():
            if idx >= len(row):
                continue
            before = row[idx]
            res = normalize(kind, before, opt, table.header[idx])
            name = table.names[idx]
            if res.value != before:
                new_rows[rownum - 1][idx] = res.value
                changes.append([str(rownum), name, before, res.value, "、".join(res.changes)])
                per_col[name] += 1
            if res.issue:
                issues.append([str(rownum), name, before, res.issue])
    return new_rows, changes, issues, per_col


def describe_types(table, types):
    return "、".join("%s=%s" % (table.names[i], TYPE_LABELS[k]) for i, k in types.items())


def parse_rows(text, table):
    """「5,8-10」のような行番号の書き方を読み、行番号の集まりを返す。"""
    first = table.header_index + 2
    last = len(table.rows)
    picked = set()
    for part in text.replace("、", ",").replace("，", ",").split(","):
        part = part.strip().replace("〜", "-").replace("～", "-")
        if not part:
            continue
        try:
            if "-" in part:
                lo, hi = (int(x) for x in part.split("-", 1))
            else:
                lo = hi = int(part)
        except ValueError:
            raise RosterError("行番号「%s」が読めません。5,8-10 のように書いてください。" % part)
        if lo > hi:
            lo, hi = hi, lo
        if lo < first or hi > last:
            raise RosterError("行番号 %s はデータの範囲（%d〜%d行目）の外です。" % (part, first, last))
        picked.update(range(lo, hi + 1))
    if not picked:
        raise RosterError("除く行が指定されていません。")
    return picked


def drop_rows(table, picked):
    """picked の行を除いた新しい表と、除いた行の一覧（元の行番号つき）を返す。"""
    kept = [r for i, r in enumerate(table.rows, 1) if i not in picked]
    removed = [["元の行番号"] + list(table.header)]
    removed += [[str(i)] + list(r) for i, r in enumerate(table.rows, 1) if i in picked]
    return kept, removed
