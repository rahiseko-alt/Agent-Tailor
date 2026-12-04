import sys

sys.dont_write_bytecode = True

import unittest  # noqa: E402

import support  # noqa: E402
from roster_core import RosterError  # noqa: E402
from roster_core.csvio import read_table  # noqa: E402
from roster_core.dupes import Rule, default_rules, duplicate_rows, find_duplicates, parse_rule  # noqa: E402
from roster_core.fuzzy import FuzzyIndex, similarity  # noqa: E402
from roster_core.normalize import Options  # noqa: E402

CSV = """氏名,電話,メール,郵便番号
山田\u3000太郎,03-1234-5678,taro@example.com,100-0001
山田太郎,0312345678,TARO@example.com,100-0001
佐藤 花子,090-1111-2222,hanako@example.com,530-0001
佐藤花子 様,,,530-0001
鈴木一郎,,,
鈴木一朗,,,
,,,
高橋次郎,045-000-0000,jiro@example.com,231-0001
"""


class DupesTest(unittest.TestCase):
    def setUp(self):
        self.tmp = support.TempDir()
        self.t = read_table(self.tmp.write("a.csv", CSV))
        self.types = {0: "name", 1: "phone", 2: "email", 3: "postal"}

    def tearDown(self):
        self.tmp.remove()

    def groups(self, rules, block=None):
        return find_duplicates(self.t, self.types, rules, Options(), block)

    def test_exact_phone_email_name(self):
        gs = self.groups([Rule(["電話"]), Rule(["メール"]), Rule(["氏名"])])
        rows = [g["rows"] for g in gs]
        self.assertIn([2, 3], rows)
        self.assertIn([4, 5], rows)  # 「様」と空白を除くと同じ
        g = gs[[g["rows"] for g in gs].index([2, 3])]
        self.assertEqual(g["strength"], "高")
        self.assertIn("3行目と電話が同じ", g["reasons"][2])
        self.assertIn("3行目とメールが同じ（メールの大文字小文字だけが違う）", g["reasons"][2])
        self.assertEqual(gs[rows.index([4, 5])]["strength"], "中")

    def test_blank_keys_never_match(self):
        gs = self.groups([Rule(["電話"]), Rule(["メール"])])
        self.assertEqual([g["rows"] for g in gs], [[2, 3]])

    def test_fuzzy(self):
        gs = self.groups([Rule(["氏名"], 0.75)])
        rows = [g["rows"] for g in gs]
        self.assertIn([6, 7], rows)  # 鈴木一郎 と 鈴木一朗
        g = gs[rows.index([6, 7])]
        self.assertEqual(g["strength"], "低")
        self.assertIn("似ている（75%）", g["reasons"][6][0])
        self.assertNotIn([6, 7], [g["rows"] for g in self.groups([Rule(["氏名"], 0.9)])])

    def test_combined_and_block(self):
        gs = self.groups([Rule(["氏名", "郵便番号"])])
        self.assertEqual([g["rows"] for g in gs], [[2, 3], [4, 5]])
        self.assertEqual(gs[0]["strength"], "高")
        # 郵便番号が空の行（鈴木）は、郵便番号で絞ると比べない
        gs = self.groups([Rule(["氏名"], 0.75)], block=["郵便番号"])
        self.assertFalse(any(6 in g["rows"] for g in gs))
        self.assertIn([2, 3], [g["rows"] for g in gs])

    def test_output_keeps_every_column_and_row(self):
        gs = self.groups([Rule(["電話"])])
        out = duplicate_rows(self.t, gs)
        self.assertEqual(out[0][:5], ["グループ", "確からしさ", "行番号", "理由", "判断（残す／消す）"])
        self.assertEqual(out[0][5:], self.t.header)
        self.assertEqual(out[1][5:], ["山田\u3000太郎", "03-1234-5678", "taro@example.com", "100-0001"])
        self.assertEqual(out[1][4], "")

    def test_default_rules(self):
        r = default_rules({"会社名": "company", "担当者": "name", "電話": "phone"})
        labels = [(x.label, x.threshold) for x in r]
        self.assertIn(("電話", None), labels)
        self.assertIn(("担当者", None), labels)
        self.assertNotIn(("会社名", None), labels)  # 同じ会社の別の人は重複ではない
        self.assertIn(("会社名＋担当者", 0.8), labels)
        self.assertIn(("会社名", None), [(x.label, x.threshold) for x in default_rules({"会社名": "company"})])

    def test_parse_rule(self):
        self.assertEqual(parse_rule("氏名+住所").cols, ["氏名", "住所"])
        self.assertEqual(parse_rule("氏名:85", fuzzy=True).threshold, 0.85)
        self.assertEqual(parse_rule("氏名", fuzzy=True).threshold, 0.8)
        with self.assertRaises(RosterError):
            parse_rule("氏名:abc", fuzzy=True)
        with self.assertRaises(RosterError):
            self.groups([Rule(["住所"])])


class FuzzyTest(unittest.TestCase):
    def test_index_matches_brute_force(self):
        words = ["山田太郎", "山田太朗", "山田花子", "佐藤一郎", "佐藤一朗", "ヤマダタロウ", "ヤマダタロー", "A", "B", "AB"]
        fi = FuzzyIndex(list(enumerate(words)))
        got = {(i, j) for i, j, _ in fi.pairs(0.7)}
        want = {(i, j) for i in range(len(words)) for j in range(i + 1, len(words))
                if similarity(words[i], words[j]) >= 0.7}
        self.assertEqual(got, want)


if __name__ == "__main__":
    unittest.main()
