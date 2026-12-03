"""検査の共通の道具。スクリプトの場所を読み込み先に足し、納品するフォルダに .pyc を残さない。"""
import atexit
import csv
import io
import os
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPTS = os.path.join(ROOT, "skills", "cleaning-rosters", "scripts")
CLI = os.path.join(SCRIPTS, "roster.py")
FIXTURES = os.path.join(ROOT, "tests", "fixtures")
if SCRIPTS not in sys.path:
    sys.path.insert(0, SCRIPTS)


def _cleanup():
    # 最初に読み込まれた検査のファイルの .pyc だけは止められないので、終わりに消す
    for d in (os.path.join(ROOT, "tests", "__pycache__"), os.path.join(SCRIPTS, "__pycache__"),
              os.path.join(SCRIPTS, "roster_core", "__pycache__")):
        shutil.rmtree(d, ignore_errors=True)


atexit.register(_cleanup)


class TempDir:
    def __init__(self):
        self.path = tempfile.mkdtemp(prefix="roster-check-")

    def write(self, name, text, encoding="utf-8"):
        p = os.path.join(self.path, name)
        with open(p, "wb") as f:
            f.write(text.encode(encoding))
        return p

    def write_bytes(self, name, data):
        p = os.path.join(self.path, name)
        with open(p, "wb") as f:
            f.write(data)
        return p

    def join(self, *names):
        return os.path.join(self.path, *names)

    def remove(self):
        shutil.rmtree(self.path, ignore_errors=True)


def read_csv(path):
    with open(path, "rb") as f:
        data = f.read()
    assert data.startswith(b"\xef\xbb\xbf"), "書き出したファイルが BOM 付き UTF-8 ではありません: %s" % path
    return list(csv.reader(io.StringIO(data[3:].decode("utf-8"), newline="")))


def read_input(path):
    """見本などの入力のファイルを読む（BOM・改行の種類に頼らない。保存のときに改行が LF に変わってもよい）。"""
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.reader(f))


def run_cli(*args):
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
    p = subprocess.run([sys.executable, CLI] + list(args), capture_output=True, env=env)
    return p.returncode, p.stdout.decode("utf-8"), p.stderr.decode("utf-8")
