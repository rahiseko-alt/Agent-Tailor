"""入れ物の版の名前（docker/content-tag.sh）: 中身が変われば変わり、関係ないファイルでは変わらない（第3回審査 R03）。"""
import os
import shutil
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(HERE, "docker", "content-tag.sh")


def tag(folder, path=None):
    env = dict(os.environ)
    if path is not None:
        env["PATH"] = path
    return subprocess.run(["sh", "-c", '. "$0"; content_tag "$1"', SCRIPT, folder], capture_output=True, text=True,
                          check=True, env=env).stdout.strip()


class ContentTagTest(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="roumu-tag-")
        os.makedirs(os.path.join(self.d, "docker"))
        os.makedirs(os.path.join(self.d, "apps", "roumu_jp", "roumu_jp"))
        self.write("docker/Dockerfile", "FROM x\n")
        self.write("apps/roumu_jp/roumu_jp/a.py", "print(1)\n")

    def tearDown(self):
        shutil.rmtree(self.d, ignore_errors=True)

    def write(self, rel, text):
        p = os.path.join(self.d, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as f:
            f.write(text)

    def test_stable_and_hex(self):
        t = tag(self.d)
        self.assertRegex(t, r"^[0-9a-f]{12}$")
        self.assertEqual(t, tag(self.d))

    def test_changes_with_code_and_dockerfile(self):
        t = tag(self.d)
        self.write("apps/roumu_jp/roumu_jp/a.py", "print(2)\n")
        t2 = tag(self.d)
        self.assertNotEqual(t, t2)
        self.write("docker/Dockerfile", "FROM y\n")
        self.assertNotEqual(t2, tag(self.d))

    def test_new_file_changes_tag(self):
        t = tag(self.d)
        self.write("apps/roumu_jp/roumu_jp/b.py", "")
        self.assertNotEqual(t, tag(self.d))

    def test_ignores_caches_and_dev(self):
        t = tag(self.d)
        self.write("apps/roumu_jp/roumu_jp/__pycache__/a.cpython-312.pyc", "x")
        self.write("apps/roumu_jp/dev/screens.js", "x")
        self.write("apps/roumu_jp/.DS_Store", "x")
        self.write("docker/compose.yaml", "x")  # 入れ物の中身ではない
        self.assertEqual(t, tag(self.d))

    def test_real_folder(self):
        self.assertRegex(tag(HERE), r"^[0-9a-f]{12}$")

    @unittest.skipUnless(shutil.which("shasum") and shutil.which("sha256sum"), "shasum と sha256sum の両方が要る")
    def test_shasum_gives_same_tag(self):
        # sha256sum が無いパソコン（macOS）では shasum を使う。同じ名前になる
        bindir = tempfile.mkdtemp(prefix="roumu-bin-")
        try:
            for tool in ("sh", "cut", "find", "sort", "printf", "wc", "tr", "cat", "shasum", "perl"):
                w = shutil.which(tool)
                if w:
                    os.symlink(w, os.path.join(bindir, tool))
            self.assertEqual(tag(self.d), tag(self.d, path=bindir))
        finally:
            shutil.rmtree(bindir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
