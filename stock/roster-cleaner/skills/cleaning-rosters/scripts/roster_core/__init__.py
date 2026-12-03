"""名簿・表の整理（roster-cleaner）の中身。Python 3.8 以上の標準ライブラリだけで動く。"""


class RosterError(Exception):
    """利用者に日本語で伝える入力の問題（ファイルが無い・読めない・列が無いなど）。終了コード 1。"""
