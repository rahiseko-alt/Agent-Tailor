"""検査で共通に使う道具。スクリプトの置き場所を読み込み先に足す。"""
import atexit
import shutil
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = ROOT / "skills" / "tallying-invoices" / "scripts"
FIXTURES = Path(__file__).resolve().parent / "fixtures"

# 納品物のフォルダに __pycache__（中身の読めないファイル）を残さない。
# 最初に読み込まれた検査のファイルの分は書かれてしまうので、終わるときに消す。
sys.dont_write_bytecode = True


def _remove_bytecode_caches():
    for folder in (ROOT / "tests" / "__pycache__", SCRIPTS / "__pycache__"):
        shutil.rmtree(folder, ignore_errors=True)


atexit.register(_remove_bytecode_caches)
sys.path.insert(0, str(SCRIPTS))

import invoice_core as core  # noqa: E402

TODAY = date(2026, 12, 3)

# 架空の登録番号。法人番号で使われていない範囲（基礎番号の先頭が 9。国税庁「法人番号の構成」で未使用）から
# 検査用の数字を計算して作った。実在の事業者の番号ではない。
VALID_A = "T7900000000101"
VALID_B = "T5900000000202"
VALID_C = "T3900000000303"


def record(**fields):
    """最小限の記録（税抜・10%）を作り、指定した項目で上書きして検査する。"""
    base = {
        "source_file": "sample.pdf",
        "doc_type": "請求書",
        "vendor_name": "株式会社サンプル商事",
        "registration_number": VALID_A,
        "issue_date": "2026-11-01",
        "price_basis": "税抜",
        "rate10_amount": "10,000",
        "rate10_tax": "1,000",
        "total": "11,000",
    }
    base.update(fields)
    base = {k: v for k, v in base.items() if v is not ...}
    return core.build_record(base, "sample", TODAY)


def levels(rec):
    return [i.level for i in rec.issues]


def messages(rec, level=None):
    return [i.message for i in rec.issues if level is None or i.level == level]
