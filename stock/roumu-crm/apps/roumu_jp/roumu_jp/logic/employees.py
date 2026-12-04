"""勤怠の名前・社員番号と、社員の台帳を結び付ける。標準ライブラリだけ。"""

AMBIGUOUS_MESSAGE = "同じ名前（または社員番号）の社員が複数いるため結び付けられません"


def _key(s):
    return " ".join((s or "").split())


def build_map(rows):
    """rows: [(社員の ID, 名前, 勤怠の社員番号)]。

    返り値: ({勤怠の名前か番号: 社員の ID}, {複数の社員に当たるため結び付けない名前・番号})。
    あとから来た方で黙って上書きしない。
    """
    found = {}
    for name, employee_name, code in rows:
        for k in {_key(employee_name), _key(code)} - {""}:
            found.setdefault(k, set()).add(name)
    out = {k: next(iter(v)) for k, v in found.items() if len(v) == 1}
    return out, {k for k, v in found.items() if len(v) > 1}
