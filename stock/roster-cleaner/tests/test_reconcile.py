import sys

sys.dont_write_bytecode = True

import unittest  # noqa: E402

import support  # noqa: E402
from roster_core import RosterError  # noqa: E402
from roster_core.csvio import read_table  # noqa: E402
from roster_core.normalize import Options  # noqa: E402
from roster_core.reconcile import reconcile  # noqa: E402

A = """顧客番号,氏名,電話,メモ
C-001,山田\u3000太郎,03-1234-5678,A だけの列
C-002,佐藤花子,090-1111-2222,
C-003,鈴木一郎,045-000-0000,
C-004,田中美咲,0466-12-3456,
C-005,中村健,011-000-0000,
C-005,中村健二,011-000-0001,
,名無し,,
C-0007,小林誠,03-0000-1111,
"""
B = """顧客ID,お名前,電話番号
Ｃ－００１,山田太郎,0312345678
C-002,佐藤花子,090-1111-9999
C-004,田中美咲,0466-12-3456
C-005,中村健,011-000-0000
C-006,新井優,06-0000-0000
C-007,小林誠,03-0000-1111
"""


def rows_by_status(out):
    header = out[0]
    return header, [dict(zip(header, r)) for r in out[1:]]


class ReconcileTest(unittest.TestCase):
    def setUp(self):
        self.tmp = support.TempDir()
        self.ta = read_table(self.tmp.write("a.csv", A))
        self.tb = read_table(self.tmp.write("b.csv", B))
        self.types = {"顧客番号": "id", "氏名": "name", "電話": "phone"}
        self.pairs = {"顧客番号": "顧客ID", "氏名": "お名前", "電話": "電話番号"}

    def tearDown(self):
        self.tmp.remove()

    def run_it(self, **kw):
        args = dict(compare=None, opt=Options(), label_a="名簿A", label_b="名簿B")
        args.update(kw)
        return reconcile(self.ta, self.tb, ["顧客番号"], self.types, self.pairs, args.pop("compare"), args.pop("opt"),
                         **args)

    def test_statuses(self):
        out, summary = self.run_it()
        header, rows = rows_by_status(out)
        st = {r["顧客番号"]: r["状態"] for r in rows}
        self.assertEqual(st["C-001"], "両方にある")   # 表記ゆれ（全角・空白・電話の書き方）は違いにしない
        self.assertEqual(st["C-002"], "値が違う")
        self.assertEqual(st["C-003"], "名簿Aだけ")
        self.assertEqual(st["C-004"], "両方にある")
        self.assertEqual(st["C-006"], "名簿Bだけ")
        self.assertEqual([r["状態"] for r in rows if r["顧客番号"] == "C-005"], ["同じ相手が複数（要確認）"] * 2)
        self.assertIn("突き合わせ不可（空欄）", st.values())
        diff = [r for r in rows if r["顧客番号"] == "C-002"][0]
        self.assertEqual(diff["違う項目"], "電話")
        self.assertEqual(diff["電話（名簿A）"], "090-1111-2222")
        self.assertEqual(diff["電話（名簿B）"], "090-1111-9999")
        self.assertEqual(diff["名簿Aの行"], "3")
        self.assertEqual(diff["名簿Bの行"], "3")
        self.assertEqual(summary["counts"]["両方にある"], 2)
        self.assertEqual(summary["only_a_cols"], ["メモ"])
        self.assertEqual(summary["compare"], ["氏名", "電話"])

    def test_every_row_appears(self):
        out, _ = self.run_it()
        _, rows = rows_by_status(out)
        a_rows = set()
        b_rows = set()
        for r in rows:
            a_rows.update(int(x) for x in r["名簿Aの行"].split("、") if x)
            b_rows.update(int(x) for x in r["名簿Bの行"].split("、") if x)
        self.assertEqual(a_rows, {n for n, _ in self.ta.data()})
        self.assertEqual(b_rows, {n for n, _ in self.tb.data()})

    def test_hint_for_near_keys(self):
        out, _ = self.run_it()
        _, rows = rows_by_status(out)
        r = [r for r in rows if r["顧客番号"] == "C-0007"][0]
        self.assertEqual(r["状態"], "名簿Aだけ")
        self.assertIn("名簿Bの7行目と似ています", r["備考"])
        out, _ = self.run_it(hint=0)
        _, rows = rows_by_status(out)
        self.assertEqual([r for r in rows if r["顧客番号"] == "C-0007"][0]["備考"], "")

    def test_compare_subset_and_missing(self):
        out, summary = self.run_it(compare=["氏名"])
        self.assertEqual(summary["compare"], ["氏名"])
        self.assertNotIn("電話（名簿A）", out[0])
        with self.assertRaises(RosterError) as cm:
            reconcile(self.ta, self.tb, ["顧客番号"], self.types, {}, None, Options())
        self.assertIn("--pair", str(cm.exception))

    def test_multi_column_key(self):
        out, _ = reconcile(self.ta, self.tb, ["氏名", "電話"], self.types, self.pairs, None, Options())
        _, rows = rows_by_status(out)
        st = {r["氏名"]: r["状態"] for r in rows}
        self.assertEqual(st["山田\u3000太郎"], "両方にある")  # 顧客番号（Ｃ－００１ と C-001）は比べる列になり、表記ゆれなので同じ
        # 電話が違うので、氏名＋電話では別の相手（Aだけ と Bだけ に分かれる）
        self.assertEqual([r["状態"] for r in rows if r["氏名"] == "佐藤花子"], ["Aだけ", "Bだけ"])
        self.assertIn("顧客番号（A）", out[0])


if __name__ == "__main__":
    unittest.main()
