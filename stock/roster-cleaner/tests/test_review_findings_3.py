"""3回目の外部の見直し（2026-12-04、監査の残り）の指摘ごとの検査。"""
import sys

sys.dont_write_bytecode = True

import os  # noqa: E402
import unittest  # noqa: E402

import support  # noqa: E402
from roster_core.csvio import read_table, safe_cell  # noqa: E402
from roster_core.dupes import Rule, find_duplicates  # noqa: E402
from roster_core.normalize import ID_SPACE_NOTE, Options, normalize  # noqa: E402
from roster_core.reconcile import reconcile  # noqa: E402


class IdInnerSpaceTest(unittest.TestCase):
    """指摘1: 番号の中の空白・ハイフンを消して同じ番号にしない。"""

    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def test_key_keeps_inner_space_and_hyphen(self):
        self.assertNotEqual(normalize("id", "AB 123").key, normalize("id", "AB123").key)
        self.assertNotEqual(normalize("id", "AB-123").key, normalize("id", "AB123").key)
        # 幅と前後の空白はそろえる
        self.assertEqual(normalize("id", " ＡＢ　１２３ ").key, normalize("id", "AB 123").key)
        self.assertEqual(normalize("id", "AB－123").key, normalize("id", "AB-123").key)

    def test_dupes_hint_instead_of_merge(self):
        t = read_table(self.tmp.write("a.csv", "会員番号,氏名\nAB 123,山田\nAB123,佐藤\nAB-123,鈴木\nX9,田中\n"))
        gs = find_duplicates(t, {0: "id", 1: "name"}, [Rule(["会員番号"])], Options())
        self.assertEqual(len(gs), 1)
        g = gs[0]
        self.assertEqual(g["rows"], [2, 3, 4])
        self.assertEqual(g["strength"], "低")
        text = "".join(g["reasons"][2])
        self.assertNotIn("会員番号が同じ", text)
        self.assertIn(ID_SPACE_NOTE, text)
        self.assertIn("要確認", text)

    def test_reconcile_does_not_match_but_hints(self):
        ta = read_table(self.tmp.write("a.csv", "顧客番号,氏名\nAB 123,山田\n"))
        tb = read_table(self.tmp.write("b.csv", "顧客番号,氏名\nAB123,山田\n"))
        out, summary = reconcile(ta, tb, ["顧客番号"], {"顧客番号": "id", "氏名": "name"}, {}, None, Options(),
                                 "A", "B")
        self.assertEqual(summary["counts"]["両方にある"], 0)
        note = out[0].index("備考")
        self.assertIn(ID_SPACE_NOTE, out[1][note])
        self.assertIn("Bの2行目", out[1][note])

    def test_case_hint_still_works(self):
        ta = read_table(self.tmp.write("a.csv", "顧客番号,氏名\nABC123,山田\n"))
        tb = read_table(self.tmp.write("b.csv", "顧客番号,氏名\nabc123,山田\n"))
        out, _ = reconcile(ta, tb, ["顧客番号"], {"顧客番号": "id", "氏名": "name"}, {}, None, Options(), "A", "B")
        note = out[0].index("備考")
        self.assertIn("大文字小文字だけが違う", out[1][note])
        self.assertNotIn(ID_SPACE_NOTE, out[1][note])

    def test_hyphen_hint_not_for_email(self):
        t = read_table(self.tmp.write("a.csv", "メール,氏名\na-b@example.com,山田\nab@example.com,佐藤\n"))
        gs = find_duplicates(t, {0: "email", 1: "name"}, [Rule(["メール"])], Options())
        self.assertEqual(gs, [])


class SafeCellLeadingSpaceTest(unittest.TestCase):
    """指摘2: 先頭の空白のあとの式の始まり（全角も）と、先頭のタブ・CR・LF も無害にする（議事録メーカーと同じ）。"""

    def test_neutralized(self):
        for v in (" =1+1", "　=1+1", "  ＠x", " @a", " +cmd", " -1+2", "　－cmd", "\t=1", "\r=1", "\n=1"):
            with self.subTest(v=v):
                self.assertTrue(safe_cell(v).startswith("'"), repr(safe_cell(v)))

    def test_plain_values_stay(self):
        for v in ("  山田", " -100", " +5", "03-1234-5678", "a=b", "", "ーー"):
            with self.subTest(v=v):
                self.assertEqual(safe_cell(v), v)


class FuzzyRowCapTest(unittest.TestCase):
    """指摘3: 似ている比べは行数の上限を別に持ち、超えたら同じかどうかの比べだけを行う。"""

    def setUp(self):
        self.tmp = support.TempDir()
        self.path = self.tmp.write("a.csv", "氏名,電話\n山田太郎,03-1111-2222\n山田太朗,03-1111-2222\n"
                                            "佐藤花子,03-3333-4444\n")

    def tearDown(self):
        self.tmp.remove()

    def test_default_cap_is_documented_value(self):
        from roster_core.dupes import FUZZY_MAX_ROWS
        self.assertEqual(FUZZY_MAX_ROWS, 20000)

    def test_over_cap_skips_fuzzy_but_keeps_exact(self):
        code, out, err = support.run_cli("dupes", self.path, "--key", "電話", "--fuzzy", "氏名",
                                         "--fuzzy-max-rows", "2")
        self.assertEqual(code, 0, err)
        self.assertIn("似ているかの比べは行いませんでした", out)
        self.assertIn("--fuzzy-max-rows", out)
        rows = support.read_csv(self.tmp.join("a_重複候補.csv"))
        reasons = "".join(r[3] for r in rows[1:])
        self.assertIn("電話が同じ", reasons)
        self.assertNotIn("似ている", reasons)

    def test_override_runs_fuzzy(self):
        code, out, err = support.run_cli("dupes", self.path, "--fuzzy", "氏名:0.7", "--fuzzy-max-rows", "0")
        self.assertEqual(code, 0, err)
        self.assertNotIn("行いませんでした", out)
        rows = support.read_csv(self.tmp.join("a_重複候補.csv"))
        self.assertIn("似ている", "".join(r[3] for r in rows[1:]))

    def test_only_fuzzy_over_cap_says_so(self):
        code, out, err = support.run_cli("dupes", self.path, "--fuzzy", "氏名", "--fuzzy-max-rows", "2")
        self.assertEqual(code, 0, err)
        self.assertIn("似ているかの比べは行いませんでした", out)
        self.assertFalse(os.path.exists(self.tmp.join("a_重複候補.csv")))


if __name__ == "__main__":
    unittest.main()
