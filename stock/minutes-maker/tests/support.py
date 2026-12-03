"""確かめの共通の準備。スクリプトの場所を通し、__pycache__ を残さない。"""
import atexit
import shutil
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
SCRIPTS = HERE.parent / "skills" / "writing-minutes" / "scripts"
FIXTURES = HERE / "fixtures"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

# 確かめを流すと Python が tests/__pycache__ を作る。納品物に混ざらないよう、終わったら消す
atexit.register(shutil.rmtree, HERE / "__pycache__", ignore_errors=True)
atexit.register(shutil.rmtree, SCRIPTS / "__pycache__", ignore_errors=True)
