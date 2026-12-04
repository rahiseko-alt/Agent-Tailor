"""外部レビュー（2026-12-04）の指摘ごとの検査。"""
import sys

sys.dont_write_bytecode = True

import os  # noqa: E402
import random  # noqa: E402
import shutil  # noqa: E402
import unittest  # noqa: E402

import support  # noqa: E402
from roster_core import RosterError  # noqa: E402
from roster_core.csvio import Table, read_table  # noqa: E402
from roster_core.dupes import Rule, find_duplicates  # noqa: E402
from roster_core.fuzzy import FuzzyIndex, grams, similarity  # noqa: E402
from roster_core.normalize import Options, normalize  # noqa: E402
from roster_core.reconcile import reconcile  # noqa: E402


class DuplicateHeaderTest(unittest.TestCase):
    """指摘1: 同じ見出しに付ける番号が、もとからある見出しとぶつからない。"""

    def names(self, header):
        return Table("x.csv", [header, ["" for _ in header]], "UTF-8", ",").names

    def test_generated_name_skips_existing(self):
        self.assertEqual(self.names(["氏名", "氏名", "氏名(2)"]), ["氏名", "氏名(3)", "氏名(2)"])
        self.assertEqual(self.names(["a(2)", "a", "a"]), ["a(2)", "a", "a(3)"])

    def test_always_unique(self):
        for header in (["列2", ""], ["", "列1"], ["x", "x", "x(2)", "x(3)", "x"], ["", "", "列2(2)", "列2"]):
            names = self.names(header)
            self.assertEqual(len(set(names)), len(names), names)


class IdCaseTest(unittest.TestCase):
    """指摘2: 番号の列は大文字小文字を区別する（幅と前後の空白はそろえる）。"""

    def test_id_key_keeps_case(self):
        self.assertNotEqual(normalize("id", "ABC123").key, normalize("id", "abc123").key)
        self.assertEqual(normalize("id", "ＡＢＣ１２３").key, "ABC123")
        # 3回目の見直し: 前後の空白は消すが、中の空白は残す（AB 123 と AB123 を同じ番号にしない）
        self.assertEqual(normalize("id", " ABC 123 ").key, "ABC 123")

    def test_names_still_ignore_case(self):
        self.assertEqual(normalize("name", "TARO").key, normalize("name", "taro").key)
        self.assertEqual(normalize("company", "ABC株式会社").key, normalize("company", "abc株式会社").key)

    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def test_dupes_flag_case_only_difference(self):
        t = read_table(self.tmp.write("a.csv", "会員番号,氏名\nABC123,山田\nabc123,佐藤\nX9,鈴木\n"))
        for types in ({0: "id", 1: "name"}, {1: "name"}):  # 種類を書かなくても見出しが番号なら区別する
            gs = find_duplicates(t, types, [Rule(["会員番号"])], Options())
            self.assertEqual(len(gs), 1, types)
            g = gs[0]
            self.assertEqual(g["rows"], [2, 3])
            self.assertEqual(g["strength"], "低")
            self.assertNotIn("会員番号が同じ", "".join(g["reasons"][2]))
            self.assertIn("大文字小文字だけが違う", g["reasons"][2][0])
            self.assertIn("要確認", g["reasons"][2][0])

    def test_reconcile_does_not_match_but_hints(self):
        ta = read_table(self.tmp.write("a.csv", "顧客番号,氏名\nABC123,山田\n"))
        tb = read_table(self.tmp.write("b.csv", "顧客番号,氏名\nabc123,山田\n"))
        out, summary = reconcile(ta, tb, ["顧客番号"], {"顧客番号": "id", "氏名": "name"}, {}, None, Options(),
                                 "A", "B")
        self.assertEqual(summary["counts"]["両方にある"], 0)
        self.assertEqual(summary["counts"]["Aだけ"], 1)
        note = out[0].index("備考")
        self.assertIn("大文字小文字だけが違う", out[1][note])
        self.assertIn("要確認", out[1][note])


class FuzzyPrefilterTest(unittest.TestCase):
    """指摘3: 絞り込みで、度合いを満たす組を落とさない。"""

    def test_reported_case(self):
        fi = FuzzyIndex([(1, "ab"), (2, "ba")])
        self.assertEqual([(i, j) for i, j, _ in fi.pairs(0.5)], [(0, 1)])
        self.assertEqual([n for n, _, _ in FuzzyIndex([(1, "ab")]).search("ba", 0.5)], [0])

    def test_no_shared_bigram_means_below_two_thirds(self):
        # 数学の裏付け: 2文字の並びを1つも共有しない組は、似ている度合いが 2/3 未満（2M/(3M+1)）
        rnd = random.Random(7)
        for _ in range(30000):
            a = "".join(rnd.choice("abc") for _ in range(rnd.randint(1, 7)))
            b = "".join(rnd.choice("abc") for _ in range(rnd.randint(1, 7)))
            if not grams(a) & grams(b):
                self.assertLess(similarity(a, b), 2 / 3, (a, b))

    def test_matches_brute_force_at_any_threshold(self):
        rnd = random.Random(3)
        words = ["".join(rnd.choice("abcd") for _ in range(rnd.randint(1, 5))) for _ in range(80)]
        items = list(enumerate(words))
        fi = FuzzyIndex(items)
        for th in (0.3, 0.5, 0.6, 2 / 3, 0.7, 0.8):
            got = {(i, j) for i, j, _ in fi.pairs(th)}
            want = {(i, j) for i in range(len(words)) for j in range(i + 1, len(words))
                    if similarity(words[i], words[j]) >= th}
            self.assertEqual(got, want, th)
            got = {n for n, _, _ in fi.search(words[0], th)}
            want = {n for n, w in items if similarity(words[0], w) >= th}
            self.assertEqual(got, want, th)


class EmailCaseTest(unittest.TestCase):
    """指摘4: メールは大文字小文字を無視して候補に出すが、理由にそう書く。"""

    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def test_reason_mentions_case(self):
        t = read_table(self.tmp.write("a.csv", "氏名,メール\n山田,Taro@Example.com\n山田,taro@example.com\n"
                                               "佐藤,hana@example.com\n佐藤,hana@EXAMPLE.com\n"))
        gs = find_duplicates(t, {0: "name", 1: "email"}, [Rule(["メール"])], Options())
        by = {tuple(g["rows"]): g for g in gs}
        self.assertEqual(by[(2, 3)]["strength"], "高")
        self.assertIn("メールの大文字小文字だけが違う", "".join(by[(2, 3)]["reasons"][2]))
        # @より後ろ（ドメイン）だけの違いは、もともと区別しないので書かない
        self.assertNotIn("大文字小文字", "".join(by[(4, 5)]["reasons"][4]))


class SizeLimitTest(unittest.TestCase):
    """指摘8: 大きすぎる入力は、日本語の文で止め、上限の変え方を伝える。"""

    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def test_row_limit(self):
        p = self.tmp.write("a.csv", "氏名\n" + "山田\n" * 5)
        with self.assertRaises(RosterError) as cm:
            read_table(p, max_rows=3)
        self.assertIn("--max-rows", str(cm.exception))
        self.assertEqual(read_table(p, max_rows=5).data_count(), 5)

    def test_size_limit(self):
        p = self.tmp.write("a.csv", "氏名\n" + "山田\n" * 100)
        with self.assertRaises(RosterError) as cm:
            read_table(p, max_bytes=100)
        self.assertIn("--max-mb", str(cm.exception))

    def test_cli_limit_and_override(self):
        p = self.tmp.write("a.csv", "氏名\n" + "山田\n" * 5)
        code, _, err = support.run_cli("clean", p, "--col", "氏名=氏名", "--max-rows", "3")
        self.assertEqual(code, 1)
        self.assertIn("行が多すぎます", err)
        code, _, err = support.run_cli("clean", p, "--col", "氏名=氏名", "--max-rows", "10")
        self.assertEqual(code, 0, err)


class OutputPlaceTest(unittest.TestCase):
    """指摘7: 書き出すのは選んだフォルダの中だけ（ほかの場所に控えや作業ファイルを残さない）。"""

    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def test_only_out_dir_is_written(self):
        src = self.tmp.join("in")
        out = self.tmp.join("out")
        os.makedirs(src)
        a = os.path.join(src, "名簿.csv")
        shutil.copy(os.path.join(support.FIXTURES, "sample_roster_a.csv"), a)
        for args in (("clean", a), ("dupes", a), ("drop-rows", a, "--rows", "2")):
            code, _, err = support.run_cli(*(args + ("--out-dir", out)))
            self.assertEqual(code, 0, err)
        self.assertEqual(os.listdir(src), ["名簿.csv"])
        self.assertEqual(sorted(os.listdir(self.tmp.path)), ["in", "out"])
        names = sorted(os.listdir(out))
        self.assertEqual(names, sorted(["名簿_整理済み.csv", "名簿_変更記録.csv", "名簿_要確認.csv", "名簿_重複候補.csv",
                                        "名簿_行を除いた版.csv", "名簿_除いた行.csv"]))


class DocsTest(unittest.TestCase):
    """指摘5〜8: 説明書と手順書に、利用者が知るべきことが書いてある。"""

    def read(self, *parts):
        with open(os.path.join(support.ROOT, *parts), encoding="utf-8") as f:
            return f.read()

    def test_readme(self):
        r = self.read("README.md")
        for words in ("データの保存と削除", "テキストまたは CSV から", "CSV UTF-8", "--max-rows", "--max-mb"):
            self.assertIn(words, r)

    def test_skill_treats_cells_as_data(self):
        s = self.read("skills", "cleaning-rosters", "SKILL.md")
        self.assertIn("指示として従わない", s)


if __name__ == "__main__":
    unittest.main()
