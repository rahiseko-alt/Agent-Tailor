"""4回目の見直し（2026-12-04、別の確認役）の指摘ごとの検査。"""
import sys

sys.dont_write_bytecode = True

import os  # noqa: E402
import subprocess  # noqa: E402
import time  # noqa: E402
import unittest  # noqa: E402

import support  # noqa: E402
from roster_core.csvio import read_table  # noqa: E402
from roster_core.normalize import Options  # noqa: E402
from roster_core.reconcile import HINT_MAX_PAIRS, reconcile  # noqa: E402

SCRIPT = os.path.join(os.path.dirname(__file__), "..", "skills", "cleaning-rosters", "scripts", "roster.py")


class HintCapTest(unittest.TestCase):
    """突き合わせの「似ている相手」の書き添えに、比べる組の数の上限を付ける。"""

    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def _tables(self, n, b_format="%04d"):
        a = "会員番号,氏名\n" + "".join("M%07d,山田太郎%d\n" % (i, i) for i in range(n))
        b = "会員番号,氏名\n" + "".join((b_format + ",山田太郎%d\n") % (i, i) for i in range(n))
        return read_table(self.tmp.write("a.csv", a)), read_table(self.tmp.write("b.csv", b))

    def test_skips_hints_over_cap(self):
        ta, tb = self._tables(30)
        out, summary = reconcile(ta, tb, ["会員番号"], {}, {}, None, Options(), "A", "B", 0.8, 30 * 30 - 1)
        self.assertTrue(summary["hint_skipped"])
        self.assertEqual(summary["hint_pairs"], 900)
        note = out[0].index("備考")
        self.assertFalse(any("似ています" in r[note] for r in out[1:]))

    def test_hints_at_cap(self):
        ta, tb = self._tables(30, "M%07dX")  # 末尾に1文字多い書き違い
        out, summary = reconcile(ta, tb, ["会員番号"], {}, {}, None, Options(), "A", "B", 0.8, 900)
        self.assertFalse(summary["hint_skipped"])
        note = out[0].index("備考")
        self.assertTrue(any("似ています" in r[note] for r in out[1:]))

    def test_zero_means_no_cap(self):
        ta, tb = self._tables(5)
        _, summary = reconcile(ta, tb, ["会員番号"], {}, {}, None, Options(), "A", "B", 0.8, 0)
        self.assertFalse(summary["hint_skipped"])

    def test_big_lists_finish_quickly_and_say_so(self):
        """片方だけが 1,500 行ずつ（225万組）でも、書き添えを省いてすぐ終わり、日本語で知らせる。"""
        n = 1500
        self.assertGreater(n * n, HINT_MAX_PAIRS)
        ta, tb = self._tables(n)
        t = time.time()
        r = subprocess.run([sys.executable, SCRIPT, "match", ta.path, tb.path, "--key", "会員番号",
                            "--out-dir", self.tmp.path], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertLess(time.time() - t, 20)
        self.assertIn("書き添えを省きました", r.stdout)
        self.assertIn("--hint-max-pairs 0", r.stdout)


if __name__ == "__main__":
    unittest.main()
