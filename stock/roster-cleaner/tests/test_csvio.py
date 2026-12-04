import sys

sys.dont_write_bytecode = True

import os  # noqa: E402
import unittest  # noqa: E402

import support  # noqa: E402
from roster_core import RosterError  # noqa: E402
from roster_core.csvio import decode_bytes, read_table, unique_path, write_csv  # noqa: E402

TEXT = "氏名,電話\r\n山田\u3000太郎,03-1234-5678\r\nﾔﾏﾀﾞ,0312345678\r\n"


class EncodingTest(unittest.TestCase):
    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def check(self, path, label):
        t = read_table(path)
        self.assertEqual(t.encoding, label)
        self.assertEqual(t.names, ["氏名", "電話"])
        self.assertEqual(list(t.data())[0], (2, ["山田\u3000太郎", "03-1234-5678"]))
        self.assertEqual(list(t.data())[1][1][0], "ﾔﾏﾀﾞ")

    def test_utf8(self):
        self.check(self.tmp.write("a.csv", TEXT, "utf-8"), "UTF-8")

    def test_utf8_bom(self):
        self.check(self.tmp.write("a.csv", TEXT, "utf-8-sig"), "UTF-8（BOM付き）")

    def test_cp932_written_here(self):
        # Shift_JIS（CP932）のファイルはこの場で作る（納品物に文字でないファイルを入れないため）
        self.check(self.tmp.write("a.csv", TEXT + "髙橋,045-123-4567\r\n", "cp932"), "Shift_JIS（CP932）")

    def test_shift_jis(self):
        self.check(self.tmp.write("a.csv", TEXT, "shift_jis"), "Shift_JIS（CP932）")

    def test_euc_jp(self):
        self.check(self.tmp.write("a.csv", TEXT, "euc_jp"), "EUC-JP")

    def test_utf16_tab(self):
        # Excel の「Unicode テキスト」は UTF-16 のタブ区切り
        p = self.tmp.write("a.txt", TEXT.replace(",", "\t"), "utf-16")
        t = read_table(p)
        self.assertEqual(t.encoding, "UTF-16")
        self.assertEqual(t.delimiter, "\t")
        self.assertEqual(t.names, ["氏名", "電話"])

    def test_forced_encoding(self):
        p = self.tmp.write("a.csv", TEXT, "cp932")
        self.assertEqual(read_table(p, encoding="cp932").names, ["氏名", "電話"])
        with self.assertRaises(RosterError) as cm:
            read_table(self.tmp.write("b.csv", TEXT, "cp932"), encoding="utf-8")
        self.assertIn("読めませんでした", str(cm.exception))

    def test_undecodable(self):
        with self.assertRaises(RosterError) as cm:
            decode_bytes(b"\xff\xff\xff\x81")
        self.assertIn("文字コード", str(cm.exception))


class ShapeTest(unittest.TestCase):
    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def test_empty_file(self):
        for body in ("", "\r\n\r\n", "   "):
            with self.assertRaises(RosterError) as cm:
                read_table(self.tmp.write("e.csv", body))
            self.assertIn("空です", str(cm.exception))

    def test_header_only(self):
        t = read_table(self.tmp.write("h.csv", "氏名,電話\n"))
        self.assertEqual(t.data_count(), 0)
        self.assertEqual(list(t.data()), [])

    def test_missing_file_and_excel(self):
        with self.assertRaises(RosterError) as cm:
            read_table(self.tmp.join("none.csv"))
        self.assertIn("見つかりません", str(cm.exception))
        with self.assertRaises(RosterError) as cm:
            read_table(self.tmp.write("book.xlsx", "x"))
        self.assertIn("CSV に書き出して", str(cm.exception))

    def test_missing_column_lists_columns(self):
        t = read_table(self.tmp.write("a.csv", TEXT))
        with self.assertRaises(RosterError) as cm:
            t.find_col("住所")
        self.assertIn("住所", str(cm.exception))
        self.assertIn("氏名、電話", str(cm.exception))

    def test_loose_column_names_and_duplicates(self):
        t = read_table(self.tmp.write("a.csv", "電話 ,ＴＥＬ,電話\n1,2,3\n"))
        self.assertEqual(t.names, ["電話", "ＴＥＬ", "電話(2)"])
        self.assertEqual(t.find_col("電話(2)"), 2)
        self.assertEqual(t.find_col("TEL"), 1)
        self.assertEqual(t.find_col("#3"), 2)
        t2 = read_table(self.tmp.write("b.csv", "顧客 番号,顧客番号 \n1,2\n"))
        with self.assertRaises(RosterError) as cm:
            t2.find_col("顧客\u3000番号")
        self.assertIn("2 つあります", str(cm.exception))

    def test_header_row_and_ragged_rows_kept(self):
        t = read_table(self.tmp.write("a.csv", "顧客名簿 2026年\n氏名,電話\n山田,1\n佐藤\n鈴木,2,余り\n"), header_row=2)
        self.assertEqual(t.names, ["氏名", "電話"])
        self.assertEqual([n for n, _ in t.data()], [3, 4, 5])
        self.assertEqual(t.rows[3], ["佐藤"])
        self.assertEqual(t.rows[4], ["鈴木", "2", "余り"])
        with self.assertRaises(RosterError):
            read_table(self.tmp.write("b.csv", "a\n"), header_row=5)

    def test_quoted_newline(self):
        t = read_table(self.tmp.write("a.csv", '氏名,備考\n山田,"1行目\n2行目"\n佐藤,x\n'))
        self.assertEqual([n for n, _ in t.data()], [2, 3])


class WriteTest(unittest.TestCase):
    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def test_bom_and_never_overwrite(self):
        p = self.tmp.join("out.csv")
        first = write_csv(p, [["氏名"], ["山田"]])
        second = write_csv(p, [["氏名"], ["佐藤"]])
        self.assertEqual(first, p)
        self.assertEqual(os.path.basename(second), "out(2).csv")
        self.assertEqual(support.read_csv(first), [["氏名"], ["山田"]])
        self.assertEqual(support.read_csv(second), [["氏名"], ["佐藤"]])
        self.assertEqual(os.path.basename(unique_path(p)), "out(3).csv")
        self.assertEqual([f for f in os.listdir(self.tmp.path) if f.endswith(".tmp")], [])

    def test_cp932_output(self):
        p = write_csv(self.tmp.join("s.csv"), [["氏名"], ["髙橋"]], "cp932")
        with open(p, "rb") as f:
            self.assertEqual(f.read().decode("cp932"), "氏名\r\n髙橋\r\n")
        with self.assertRaises(RosterError) as cm:
            write_csv(self.tmp.join("t.csv"), [["氏名"], ["𠮷野"]], "cp932")
        self.assertIn("Shift_JIS で書けない文字", str(cm.exception))
        self.assertFalse(os.path.exists(self.tmp.join("t.csv")))




class FormulaGuardTest(unittest.TestCase):
    """Excel で式として動く値は、頭に ' を付けて書き出す（CSV の数式注入の対策）。"""

    def setUp(self):
        self.tmp = support.TempDir()

    def tearDown(self):
        self.tmp.remove()

    def test_formulas_are_neutralized(self):
        from roster_core.csvio import safe_cell
        for v in ["=cmd|calc", "＝HYPERLINK(\"x\")", "@SUM(A1)", "＠x", "+cmd", "-1+2", "\tx", "\rx", "\nx", "－cmd"]:
            self.assertTrue(safe_cell(v).startswith("'"), v)

    def test_plain_values_stay(self):
        from roster_core.csvio import safe_cell
        for v in ["山田", "03-1234-5678", "-100", "+5", "1.5", "", "a=b"]:
            self.assertEqual(safe_cell(v), v)

    def test_written_file_has_guard(self):
        path = write_csv(os.path.join(self.tmp.path, "out.csv"), [["名前"], ["=cmd|calc"], ["山田"]])
        with open(path, encoding="utf-8-sig") as f:
            text = f.read()
        self.assertIn("'=cmd|calc", text)
        self.assertIn("山田", text)


if __name__ == "__main__":
    unittest.main()
