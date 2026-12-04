"""2回目の外部レビュー（2026-12-04）の指摘ごとの検査。"""
import sys

sys.dont_write_bytecode = True

import os  # noqa: E402
import unittest  # noqa: E402

import support  # noqa: E402
from roster_core.csvio import read_table  # noqa: E402
from roster_core.dupes import Rule, find_duplicates  # noqa: E402
from roster_core.normalize import Options, guess_type  # noqa: E402
from roster_core.reconcile import reconcile  # noqa: E402


class IdHeaderTest(unittest.TestCase):
    """指摘1: 会員ID・商品CD・品番・code などの見出しは番号の列として扱う。"""

    def test_id_like_headers(self):
        for h in ("会員ID", "顧客ID", "顧客ＩＤ", "商品CD", "商品ｃｄ", "品番", "code", "Code", "ID", "cd",
                  "customer_id", "Item Code", "会員ID(新)", "取引先コード", "会員番号"):
            with self.subTest(h=h):
                self.assertEqual(guess_type(h), "id")

    def test_not_id_headers(self):
        for h in ("valid", "paid", "Paid", "Android", "idea", "barcode"):
            with self.subTest(h=h):
                self.assertNotEqual(guess_type(h), "id")

    def test_other_kinds_stay(self):
        for h, want in (("電話番号", "phone"), ("郵便番号", "postal"), ("zip code", "postal"),
                        ("postal code", "postal"), ("メールアドレス", "email"), ("氏名", "name")):
            with self.subTest(h=h):
                self.assertEqual(guess_type(h), want)

    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def test_dupes_keep_case_for_id_header(self):
        for header in ("会員ID", "商品CD", "品番", "code"):
            with self.subTest(header=header):
                t = read_table(self.tmp.write("a.csv", "%s,氏名\nab1,山田\nAB1,佐藤\n" % header))
                gs = find_duplicates(t, {1: "name"}, [Rule([header])], Options())
                self.assertEqual(len(gs), 1)
                self.assertNotEqual(gs[0]["strength"], "中")
                self.assertIn("大文字小文字だけが違う", gs[0]["reasons"][2][0])


class CaseHintAllKeysTest(unittest.TestCase):
    """指摘2: 大文字小文字だけが違う知らせは、もう片方の全部の行と比べる。"""

    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def test_hint_even_if_other_row_matched(self):
        ta = read_table(self.tmp.write("a.csv", "番号,氏名\nB-02,山田\nb-02,佐藤\n"))
        tb = read_table(self.tmp.write("b.csv", "番号,氏名\nB-02,山田\n"))
        out, summary = reconcile(ta, tb, ["番号"], {"番号": "id", "氏名": "name"}, {}, None, Options(), "A", "B")
        self.assertEqual(summary["counts"]["両方にある"], 1)
        self.assertEqual(summary["counts"]["Aだけ"], 1)
        note, a_row = out[0].index("備考"), out[0].index("Aの行")
        row = [r for r in out[1:] if r[a_row] == "3"][0]
        self.assertEqual(row[0], "Aだけ")
        self.assertIn("Bの2行目", row[note])
        self.assertIn("大文字小文字だけが違う", row[note])


class NegativeLimitTest(unittest.TestCase):
    """指摘3: 上限にマイナスを書いたら、指定の誤りとして日本語で止める。"""

    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def test_negative_limits(self):
        p = self.tmp.write("a.csv", "氏名\n山田\n")
        for opt in ("--max-rows", "--max-mb"):
            with self.subTest(opt=opt):
                code, _, err = support.run_cli("clean", p, "--col", "氏名=氏名", opt, "-1")
                self.assertEqual(code, 2, err)
                self.assertIn(opt, err)
                self.assertIn("0 以上", err)
                self.assertNotIn("argument", err)
                self.assertNotIn("上限は -1", err)

    def test_not_finite_limits(self):
        """nan・inf などの数でない値は、思わぬ問題ではなく指定の誤り（終了コード 2）にする。"""
        p = self.tmp.write("a.csv", "氏名\n山田\n")
        for opt in ("--max-rows", "--max-mb"):
            for val in ("nan", "inf", "-inf", "NaN", "Infinity", "1e999"):
                with self.subTest(opt=opt, val=val):
                    code, _, err = support.run_cli("clean", p, "--col", "氏名=氏名", "--out-dir", self.tmp.join(),
                                                   "%s=%s" % (opt, val))
                    self.assertEqual(code, 2, err)
                    self.assertIn(opt, err)
                    self.assertIn("0 以上", err)
                    self.assertNotIn("思わぬ問題", err)
                    self.assertNotIn("Error", err)

    def test_zero_means_no_limit(self):
        p = self.tmp.write("a.csv", "氏名\n山田\n")
        code, _, err = support.run_cli("clean", p, "--col", "氏名=氏名", "--max-rows", "0", "--max-mb", "0",
                                       "--out-dir", self.tmp.join())
        self.assertEqual(code, 0, err)


class CustomizeDocsTest(unittest.TestCase):
    """指摘4: 顧客に合わせて変える所を説明書の1か所にまとめる。"""

    def test_readme_section(self):
        with open(os.path.join(support.ROOT, "README.md"), encoding="utf-8") as f:
            r = f.read()
        self.assertIn("## 顧客に合わせて変える所", r)
        sec = r.split("## 顧客に合わせて変える所", 1)[1].split("\n## ", 1)[0]
        for words in ("--col", "--max-rows", "--max-mb", "--out-dir", "--hint", "normalize.py"):
            self.assertIn(words, sec)


if __name__ == "__main__":
    unittest.main()
