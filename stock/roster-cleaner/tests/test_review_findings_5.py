"""5回目の見直し（2026-12-04、外部の監査）の指摘ごとの検査。

重複探しの「似ている」の比べは、行数の上限（20,000 行）だけでは組の数（約2億組）を抑えられないので、
比べる組の数にも上限（FUZZY_MAX_PAIRS）を付けた。超えたら「同じ」の比べだけを行い、知らせる。
"""
import sys

sys.dont_write_bytecode = True

import os  # noqa: E402
import unittest  # noqa: E402

import support  # noqa: E402
from roster_core.csvio import read_table  # noqa: E402
from roster_core.dupes import FUZZY_MAX_PAIRS, Rule, fuzzy_pair_count  # noqa: E402
from roster_core.normalize import Options  # noqa: E402

# 架空の名簿（実在の人・会社ではない）
CSV = ("氏名,電話,都道府県\n"
       "山田太郎,03-1111-2222,東京都\n"
       "山田太朗,03-1111-2222,東京都\n"
       "佐藤花子,06-3333-4444,大阪府\n"
       "佐藤花代,06-5555-6666,大阪府\n"
       "鈴木一郎,052-777-8888,愛知県\n"
       ",011-999-0000,北海道\n")


class PairCountTest(unittest.TestCase):
    def setUp(self):
        self.tmp = support.TempDir()
        self.t = read_table(self.tmp.write("a.csv", CSV))
        self.types = {0: "name", 1: "phone", 2: "text"}

    def tearDown(self):
        self.tmp.remove()

    def count(self, rules, block=None):
        return fuzzy_pair_count(self.t, self.types, rules, Options(), block)

    def test_default_is_documented_value(self):
        self.assertEqual(FUZZY_MAX_PAIRS, 2_000_000)

    def test_unblocked_counts_all_pairs_of_nonempty_rows(self):
        # 氏名が空の行は比べないので、5行 → 5×4÷2 = 10組
        self.assertEqual(self.count([Rule(["氏名"], 0.8)]), 10)

    def test_counts_each_fuzzy_rule_and_ignores_same_rules(self):
        rules = [Rule(["電話"]), Rule(["氏名"], 0.8), Rule(["氏名", "都道府県"], 0.8)]
        self.assertEqual(self.count(rules), 20)
        self.assertEqual(self.count([Rule(["電話"])]), 0)

    def test_block_counts_pairs_inside_each_block(self):
        # 東京都2行・大阪府2行・愛知県1行 → 1 + 1 + 0 = 2組（氏名が空の北海道の行は数えない）
        self.assertEqual(self.count([Rule(["氏名"], 0.8)], ["都道府県"]), 2)


class PairCapCliTest(unittest.TestCase):
    def setUp(self):
        self.tmp = support.TempDir()
        self.path = self.tmp.write("a.csv", CSV)
        self.out = self.tmp.join("a_重複候補.csv")

    def tearDown(self):
        self.tmp.remove()

    def reasons(self):
        return "".join(r[3] for r in support.read_csv(self.out)[1:])

    def test_over_cap_skips_fuzzy_but_keeps_exact(self):
        code, out, err = support.run_cli("dupes", self.path, "--key", "電話", "--fuzzy", "氏名",
                                         "--fuzzy-max-pairs", "9")
        self.assertEqual(code, 0, err)
        self.assertIn("比べる組が 10 組あり、上限（9 組）を超えるため、似ているかの比べは行いませんでした", out)
        self.assertIn("氏名が似ている", out)
        self.assertIn("--block", out)
        self.assertIn("--fuzzy-max-pairs 0", out)
        reasons = self.reasons()
        self.assertIn("電話が同じ", reasons)
        self.assertNotIn("似ている", reasons)

    def test_at_cap_runs_fuzzy(self):
        code, out, err = support.run_cli("dupes", self.path, "--fuzzy", "氏名:0.7", "--fuzzy-max-pairs", "10")
        self.assertEqual(code, 0, err)
        self.assertNotIn("行いませんでした", out)
        self.assertIn("似ている", self.reasons())

    def test_zero_means_no_cap(self):
        code, out, err = support.run_cli("dupes", self.path, "--fuzzy", "氏名:0.7", "--fuzzy-max-pairs", "0")
        self.assertEqual(code, 0, err)
        self.assertNotIn("行いませんでした", out)
        self.assertIn("似ている", self.reasons())

    def test_block_brings_pairs_under_cap(self):
        code, out, err = support.run_cli("dupes", self.path, "--fuzzy", "氏名:0.7", "--block", "都道府県",
                                         "--fuzzy-max-pairs", "2")
        self.assertEqual(code, 0, err)
        self.assertNotIn("行いませんでした", out)
        self.assertIn("似ている", self.reasons())

    def test_only_fuzzy_over_cap_writes_nothing(self):
        code, out, err = support.run_cli("dupes", self.path, "--fuzzy", "氏名", "--fuzzy-max-pairs", "1")
        self.assertEqual(code, 0, err)
        self.assertIn("似ているかの比べは行いませんでした", out)
        self.assertIn("ファイルは書き出していません", out)
        self.assertFalse(os.path.exists(self.out))

    def test_default_rules_over_cap(self):
        # 列の種類から決まる既定の決まり（電話が同じ・氏名が同じ・氏名が似ている）でも、似ている比べだけを省く
        code, out, err = support.run_cli("dupes", self.path, "--fuzzy-max-pairs", "1")
        self.assertEqual(code, 0, err)
        self.assertIn("似ているかの比べは行いませんでした", out)
        self.assertIn("電話が同じ", self.reasons())

    def test_default_cap_applies_without_option(self):
        # 2,001 行 → 2,001×2,000÷2 = 2,001,000 組で、既定の上限（200万組）を超える。似ている比べを省くのですぐ終わる
        body = "".join("山田太郎%d,03-%04d-%04d\n" % (i, i, i) for i in range(2001))
        path = self.tmp.write("big.csv", "氏名,電話\n" + body)
        code, out, err = support.run_cli("dupes", path, "--key", "電話", "--fuzzy", "氏名")
        self.assertEqual(code, 0, err)
        self.assertIn("比べる組が 2,001,000 組あり、上限（2,000,000 組）を超える", out)

    def test_negative_is_rejected(self):
        code, out, err = support.run_cli("dupes", self.path, "--fuzzy", "氏名", "--fuzzy-max-pairs", "-1")
        self.assertNotEqual(code, 0)


if __name__ == "__main__":
    unittest.main()
