import sys

sys.dont_write_bytecode = True

import hashlib  # noqa: E402
import os  # noqa: E402
import shutil  # noqa: E402
import unittest  # noqa: E402

import support  # noqa: E402


def digest(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


class CliTest(unittest.TestCase):
    def setUp(self):
        self.tmp = support.TempDir()
        self.a = os.path.join(self.tmp.path, "名簿A.csv")
        self.b = os.path.join(self.tmp.path, "名簿B.csv")
        shutil.copy(os.path.join(support.FIXTURES, "sample_roster_a.csv"), self.a)
        shutil.copy(os.path.join(support.FIXTURES, "sample_roster_b.csv"), self.b)

    def tearDown(self):
        self.tmp.remove()

    def test_clean_writes_new_files_and_keeps_original(self):
        before = digest(self.a)
        code, out, err = support.run_cli("clean", self.a)
        self.assertEqual(code, 0, err)
        self.assertEqual(digest(self.a), before)
        self.assertIn("元のファイルは変えていません", out)
        cleaned = support.read_csv(self.tmp.join("名簿A_整理済み.csv"))
        log = support.read_csv(self.tmp.join("名簿A_変更記録.csv"))
        issues = support.read_csv(self.tmp.join("名簿A_要確認.csv"))
        original = support.read_input(self.a)
        self.assertEqual(len(cleaned), len(original))
        self.assertEqual(cleaned[0], original[0])
        self.assertEqual(log[0], ["行番号", "列", "変更前", "変更後", "直した内容"])
        # 変更記録は、変わったマスすべてをちょうど1回ずつ持つ
        # 書き出したファイルは、式として動く値の頭に ' が付く（数式注入の対策）ので、元の値にも同じ処理をして比べる
        from roster_core.csvio import safe_cell
        changed = {(str(r), original[0][c]): (safe_cell(original[r - 1][c]), cleaned[r - 1][c])
                   for r in range(1, len(original) + 1) for c in range(len(original[r - 1]))
                   if safe_cell(original[r - 1][c]) != cleaned[r - 1][c]}
        logged = {(row[0], row[1]): (row[2], row[3]) for row in log[1:]}
        self.assertEqual(len(logged), len(log) - 1)
        self.assertEqual(logged, changed)
        self.assertTrue(all(row[4] for row in log[1:]))
        self.assertIn(("2", "電話番号"), logged)
        self.assertEqual(logged[("2", "電話番号")], ("0312345678", "03-1234-5678"))
        self.assertIn(["7", "電話番号", "03-9876-5432 内線12"], [r[:3] for r in issues])
        # 空の行もそのまま残る
        self.assertEqual(cleaned[10], [""] * 9)

    def test_clean_twice_does_not_overwrite(self):
        self.assertEqual(support.run_cli("clean", self.a)[0], 0)
        self.assertEqual(support.run_cli("clean", self.a, "--col", "電話番号=電話")[0], 0)
        self.assertTrue(os.path.exists(self.tmp.join("名簿A_整理済み(2).csv")))
        log2 = support.read_csv(self.tmp.join("名簿A_変更記録(2).csv"))
        self.assertEqual({r[1] for r in log2[1:]}, {"電話番号"})

    def test_crlf_and_lf_give_same_result(self):
        # 改行の種類（CRLF・LF）で結果が変わらない。CRLF のファイルはこの場で作る
        body = "氏名,電話\n山田 太郎,0312345678\n"
        crlf = self.tmp.write("crlf.csv", body.replace("\n", "\r\n"), "utf-8-sig")
        lf = self.tmp.write("lf.csv", body)
        self.assertEqual(support.run_cli("clean", crlf)[0], 0)
        self.assertEqual(support.run_cli("clean", lf)[0], 0)
        self.assertEqual(support.read_csv(self.tmp.join("crlf_整理済み.csv")),
                         support.read_csv(self.tmp.join("lf_整理済み.csv")))

    def test_clean_cp932_input_and_output(self):
        p = self.tmp.write("sjis.csv", "氏名,電話\r\nﾔﾏﾀﾞ ﾀﾛｳ,0312345678\r\n", "cp932")
        code, out, err = support.run_cli("clean", p, "--out-encoding", "cp932", "--out-dir", self.tmp.join("出力"))
        self.assertEqual(code, 0, err)
        self.assertIn("Shift_JIS", out)
        with open(self.tmp.join("出力", "sjis_整理済み.csv"), "rb") as f:
            self.assertEqual(f.read().decode("cp932"), "氏名,電話\r\nヤマダ\u3000タロウ,03-1234-5678\r\n")

    def test_dupes_and_drop_rows(self):
        support.run_cli("clean", self.a)
        cleaned = self.tmp.join("名簿A_整理済み.csv")
        before = digest(cleaned)
        code, out, err = support.run_cli("dupes", cleaned)
        self.assertEqual(code, 0, err)
        self.assertIn("行は消していません", out)
        self.assertEqual(digest(cleaned), before)
        dup = support.read_csv(self.tmp.join("名簿A_整理済み_重複候補.csv"))
        groups = {}
        for r in dup[1:]:
            groups.setdefault(r[0], []).append(r[2])
        self.assertIn(["2", "3", "12"], groups.values())
        self.assertIn(["5", "6"], groups.values())
        code, out, err = support.run_cli("drop-rows", cleaned, "--rows", "3,6")
        self.assertEqual(code, 0, err)
        kept = support.read_csv(self.tmp.join("名簿A_整理済み_行を除いた版.csv"))
        removed = support.read_csv(self.tmp.join("名簿A_整理済み_除いた行.csv"))
        self.assertEqual(len(kept), len(support.read_csv(cleaned)) - 2)  # 書き出したファイルは BOM 付き
        self.assertEqual([r[0] for r in removed[1:]], ["3", "6"])
        self.assertEqual(digest(cleaned), before)

    def test_dupes_none_found(self):
        p = self.tmp.write("u.csv", "氏名,電話\n山田,03-1111-1111\n佐藤,03-2222-2222\n")
        code, out, _ = support.run_cli("dupes", p)
        self.assertEqual(code, 0)
        self.assertIn("見つかりませんでした", out)

    def test_match(self):
        code, out, err = support.run_cli("match", self.a, self.b, "--key", "顧客番号", "--pair", "担当者=担当者名",
                                         "--pair", "電話番号=電話", "--pair", "メール=メールアドレス",
                                         "--label-a", "名簿A", "--label-b", "名簿B")
        self.assertEqual(code, 0, err)
        res = support.read_csv(self.tmp.join("名簿A_と_名簿B_突合結果.csv"))
        st = {r[3]: r[0] for r in res[1:]}
        self.assertEqual(st["A-001"], "両方にある")
        self.assertEqual(st["A-003"], "値が違う")
        self.assertEqual(st["A-008"], "名簿Aだけ")
        self.assertEqual(st["B-101"], "名簿Bだけ")
        self.assertIn("片方にしかない列", out)

    def test_inspect(self):
        code, out, err = support.run_cli("inspect", self.a)
        self.assertEqual(code, 0, err)
        self.assertIn("電話番号 [電話]", out)
        code, out, _ = support.run_cli("inspect", self.a, "--json")
        self.assertIn('"推し量った種類": "電話"', out)

    def test_errors_are_japanese_with_exit_codes(self):
        code, _, err = support.run_cli("clean", self.tmp.join("無い.csv"))
        self.assertEqual(code, 1)
        self.assertIn("ファイルが見つかりません", err)
        code, _, err = support.run_cli("clean", self.a, "--col", "電話=電話")
        self.assertEqual(code, 1)
        self.assertIn("列「電話」が見つかりません", err)
        code, _, err = support.run_cli("clean", self.a, "--col", "電話番号=でんわ")
        self.assertEqual(code, 1)
        self.assertIn("使える種類", err)
        code, _, err = support.run_cli("clean", self.tmp.write("空.csv", ""))
        self.assertEqual(code, 1)
        self.assertIn("ファイルが空です", err)
        code, _, err = support.run_cli("match", self.a, self.b, "--key", "担当者")
        self.assertEqual(code, 1)
        self.assertIn("--pair", err)
        code, _, err = support.run_cli("drop-rows", self.a, "--rows", "1")
        self.assertEqual(code, 1)
        self.assertIn("データの範囲", err)
        code, _, err = support.run_cli("clean")
        self.assertEqual(code, 2)
        self.assertIn("指定の誤り: 次の指定が足りません", err)
        code, _, err = support.run_cli("unknown")
        self.assertEqual(code, 2)
        self.assertIn("選べません", err)
        self.assertNotIn("Traceback", err)

    def test_help_is_japanese(self):
        code, out, _ = support.run_cli("-h")
        self.assertEqual(code, 0)
        self.assertIn("使い方", out)
        self.assertIn("突き合わせる", out)


if __name__ == "__main__":
    unittest.main()
