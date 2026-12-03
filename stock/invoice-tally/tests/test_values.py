"""金額と日付の読み取り（全角・カンマ・￥・円・和暦など）。"""
import unittest
from datetime import date
from decimal import Decimal

from helpers import core


class Amounts(unittest.TestCase):
    def test_accepted_forms(self):
        cases = [
            ("55,000", 55000), ("５５，０００", 55000), ("￥55,000", 55000), ("¥55,000-", 55000),
            ("55,000円", 55000), ("55,000円（税込）", 55000), (" 1 234 ", 1234), ("△1,000", -1000),
            ("▲500", -500), ("-300", -300), ("\\2,200", 2200), ("0", 0), (1200, 1200), (1200.0, 1200),
        ]
        for written, expected in cases:
            with self.subTest(written=written):
                value = core.parse_amount(written)
                self.assertIsInstance(value, Decimal)
                self.assertEqual(value, Decimal(expected))

    def test_not_written_and_unreadable(self):
        self.assertIsNone(core.parse_amount(None))
        self.assertIsNone(core.parse_amount(""))
        self.assertEqual(core.parse_amount("【要確認】"), core.UNREADABLE)
        self.assertEqual(core.parse_amount("要確認"), core.UNREADABLE)

    def test_rejected_forms(self):
        for written in ("1000.5", "12,3a4", "五千円", "1万円", True, [100], "--"):
            with self.subTest(written=written):
                with self.assertRaises(core.ValueParseError):
                    core.parse_amount(written)


class Dates(unittest.TestCase):
    def test_accepted_forms(self):
        cases = {
            "2026-11-05": date(2026, 11, 5), "2026/11/5": date(2026, 11, 5), "2026.11.05": date(2026, 11, 5),
            "2026年11月5日": date(2026, 11, 5), "２０２６年１１月５日": date(2026, 11, 5),
            "令和8年11月5日": date(2026, 11, 5), "R8.11.5": date(2026, 11, 5), "r8/11/5": date(2026, 11, 5),
            "令和元年5月1日": date(2019, 5, 1), "平成31年4月30日": date(2019, 4, 30), "H30.1.1": date(2018, 1, 1),
        }
        for written, expected in cases.items():
            with self.subTest(written=written):
                self.assertEqual(core.parse_date(written), expected)

    def test_rejected_forms(self):
        for written in ("2026-02-30", "26/11/05", "11月5日", "昭和64年1月1日", 20261105):
            with self.subTest(written=written):
                with self.assertRaises(core.ValueParseError):
                    core.parse_date(written)

    def test_unreadable(self):
        self.assertEqual(core.parse_date("【要確認】"), core.UNREADABLE)
        self.assertIsNone(core.parse_date(None))


if __name__ == "__main__":
    unittest.main()
