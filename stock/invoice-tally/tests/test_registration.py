"""登録番号（T + 13桁）の検査用の数字。"""
import random
import unittest

from helpers import VALID_A, VALID_B, VALID_C, core


class CheckDigitFromNTA(unittest.TestCase):
    def test_nta_worked_example(self):
        # 国税庁「チェックデジットの計算」の例: 会社法人等番号 700110005901 → 検査用の数字 8 → 8700110005901
        # https://www.houjin-bangou.nta.go.jp/documents/checkdigit.pdf
        self.assertEqual(core.registration_check_digit("700110005901"), 8)
        shown, digits, issues = core.check_registration("T8700110005901")
        self.assertEqual((shown, digits, issues), ("T8700110005901", "8700110005901", []))

    def test_nta_own_corporate_number(self):
        # 国税庁自身の法人番号（法人番号公表サイトで公表）: 7000012050002
        _, digits, issues = core.check_registration("T7000012050002")
        self.assertEqual(digits, "7000012050002")
        self.assertEqual(issues, [])

    def test_nta_placeholder_is_not_a_valid_number(self):
        # 国税庁 Q&A 問57 の記載例に使われている T1234567890123 は、説明用の仮の番号で検査用の数字が合わない
        _, digits, issues = core.check_registration("T1234567890123")
        self.assertIsNone(digits)
        self.assertEqual([i.level for i in issues], [core.ERROR])
        self.assertIn("計算した値（9）", issues[0].message)


class ValidAndInvalid(unittest.TestCase):
    def test_fixture_numbers_are_valid(self):
        for number in (VALID_A, VALID_B, VALID_C):
            with self.subTest(number=number):
                self.assertEqual(core.check_registration(number)[2], [])

    def test_every_check_digit_value_appears(self):
        # 1〜9 のすべての検査用の数字について、計算どおりなら合格、それ以外の先頭の数字なら不合格
        rng = random.Random(20261203)
        seen = set()
        while len(seen) < 9:
            base = "9" + "".join(rng.choice("0123456789") for _ in range(11))
            cd = core.registration_check_digit(base)
            seen.add(cd)
            self.assertTrue(1 <= cd <= 9)
            self.assertEqual(core.check_registration(f"T{cd}{base}")[2], [])
            for wrong in "0123456789":
                if int(wrong) != cd:
                    self.assertIsNone(core.check_registration(f"T{wrong}{base}")[1])

    def test_single_digit_misread_is_caught(self):
        # 1桁の読み違いはほぼ見つかる。ただし 0 と 9 の取り違えは算式の性質で見つからない（9 の倍数だけずれるため）
        digits = VALID_A[1:]
        for pos in range(1, 13):
            for repl in "0123456789":
                if repl == digits[pos]:
                    continue
                changed = "T" + digits[:pos] + repl + digits[pos + 1:]
                undetectable = {digits[pos], repl} == {"0", "9"}
                with self.subTest(changed=changed):
                    ok = core.check_registration(changed)[1] is not None
                    self.assertEqual(ok, undetectable)

    def test_wrong_check_digit(self):
        _, digits, issues = core.check_registration("T3900000000304")
        self.assertIsNone(digits)
        self.assertIn("計算した値（2）", issues[0].message)

    def test_full_width_lower_case_and_hyphens(self):
        full_width = VALID_B.translate(str.maketrans("T0123456789", "Ｔ０１２３４５６７８９"))
        for written in (full_width, "t5900000000202", "T5-9000-0000-0202", "T 5 9000 0000 0202"):
            with self.subTest(written=written):
                shown, digits, issues = core.check_registration(written)
                self.assertEqual(shown, VALID_B)
                self.assertEqual(issues, [])

    def test_missing_t_is_flagged_but_checked(self):
        shown, digits, issues = core.check_registration("7900000000101")
        self.assertEqual(shown, VALID_A)
        self.assertEqual([i.level for i in issues], [core.CHECK])

    def test_wrong_length_or_letters(self):
        for written in ("T790000000010", "T79000000001011", "T79000000001O1", "X7900000000101", ""):
            with self.subTest(written=written):
                _, digits, issues = core.check_registration(written)
                self.assertIsNone(digits)
                self.assertEqual([i.level for i in issues], [core.ERROR])

    def test_lookup_url(self):
        self.assertEqual(core.lookup_url("8700110005901"),
                         "https://www.invoice-kohyo.nta.go.jp/regno-search/detail?selRegNo=8700110005901")


if __name__ == "__main__":
    unittest.main()
