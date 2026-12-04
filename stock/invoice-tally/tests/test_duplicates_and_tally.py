"""重複の発見と、月別・取引先別の集計。"""
import unittest
from decimal import Decimal

from helpers import VALID_A, VALID_B, core, record


class Duplicates(unittest.TestCase):
    def test_same_vendor_and_number_with_different_notation(self):
        a = record(source_file="a.pdf", vendor_name="株式会社サンプル商事", invoice_number="INV-001")
        b = record(source_file="b.pdf", vendor_name="㈱サンプル商事", invoice_number="ｉｎｖ－００１",
                   issue_date="2026-11-02")
        found = core.find_duplicates([a, b])
        self.assertEqual([d.level for d in found], [core.DUP_SURE])
        self.assertEqual([r.source_file for r in found[0].records], ["a.pdf", "b.pdf"])

    def test_same_vendor_date_total_without_numbers(self):
        a = record(source_file="a.jpg", registration_number=None, vendor_name="サンプル食堂")
        b = record(source_file="b.jpg", registration_number=None, vendor_name="サンプル 食堂")
        found = core.find_duplicates([a, b])
        self.assertEqual([d.level for d in found], [core.DUP_MAYBE])

    def test_sure_duplicate_is_not_reported_twice(self):
        a = record(source_file="a.pdf", invoice_number="1")
        b = record(source_file="b.pdf", invoice_number="1")
        self.assertEqual(len(core.find_duplicates([a, b])), 1)

    def test_same_registration_number_means_same_vendor(self):
        a = record(source_file="a.pdf", vendor_name="サンプル商事", invoice_number="77")
        b = record(source_file="b.pdf", vendor_name="SAMPLE SHOJI", invoice_number="77")
        self.assertEqual(len(core.find_duplicates([a, b])), 1)

    def test_number_and_name_link(self):
        # 片方に登録番号が無くても、同じ名前の記録に番号があれば同じ取引先とみなす
        a = record(source_file="a.pdf", invoice_number="77")
        b = record(source_file="b.pdf", registration_number=None, invoice_number="77")
        self.assertEqual(len(core.find_duplicates([a, b])), 1)

    def test_different_vendors_are_not_duplicates(self):
        a = record(source_file="a.pdf", invoice_number="77")
        b = record(source_file="b.pdf", vendor_name="サンプル物産", registration_number=VALID_B, invoice_number="77")
        self.assertEqual(core.find_duplicates([a, b]), [])

    def test_same_total_on_other_days_is_not_duplicate(self):
        a = record(source_file="a.pdf", issue_date="2026-10-01")
        b = record(source_file="b.pdf", issue_date="2026-11-01")
        self.assertEqual(core.find_duplicates([a, b]), [])

    def test_mark_duplicates_sets_result(self):
        a = record(source_file="a.pdf", invoice_number="1")
        b = record(source_file="b.pdf", invoice_number="1")
        core.mark_duplicates(core.find_duplicates([a, b]))
        self.assertEqual((a.result, b.result), (core.CHECK, core.CHECK))
        self.assertIn("b.pdf", a.issues[-1].message)


class Tally(unittest.TestCase):
    def setUp(self):
        self.records = [
            record(source_file="1.pdf", issue_date="2026-10-05", rate10_amount="10,000", rate10_tax="1,000",
                   total="11,000"),
            record(source_file="2.jpg", vendor_name="サンプル青果店", registration_number=VALID_B,
                   issue_date="2026-10-20", price_basis="税込", rate10_amount="1,100", rate10_tax="100",
                   rate8_amount="540", rate8_tax="40", total="1,640"),
            record(source_file="3.pdf", vendor_name="㈱サンプル商事", issue_date="2026-11-02",
                   rate10_amount="20,000", rate10_tax="2,000", total="22,000"),
            record(source_file="4.jpg", vendor_name="サンプル青果店", registration_number=VALID_B,
                   issue_date="2026-11-03", price_basis="税込", rate8_amount="1,080", rate8_tax="【要確認】",
                   total="1,080"),
            record(source_file="5.pdf", issue_date=None, rate10_amount="1,000", rate10_tax="100", total="1,100"),
        ]

    def test_by_month(self):
        rows = core.tally(self.records, "month")
        self.assertEqual([r.label for r in rows], ["2026-10", "2026-11", core.UNKNOWN_MONTH])
        october, november, unknown = rows
        self.assertEqual(october.count, 2)
        self.assertEqual(october.sums["net10"], Decimal(11000))
        self.assertEqual(october.sums["tax10"], Decimal(1100))
        self.assertEqual(october.sums["net8"], Decimal(500))
        self.assertEqual(october.sums["tax8"], Decimal(40))
        self.assertEqual(october.sums["total"], Decimal(12640))
        # 読めない税額のある 4.jpg は件数にだけ入り、金額は足さない
        self.assertEqual((november.count, november.pending), (2, 1))
        self.assertEqual(november.sums["total"], Decimal(22000))
        self.assertEqual(unknown.sums["total"], Decimal(1100))

    def test_by_vendor(self):
        rows = core.tally(self.records, "vendor")
        labels = [(r.label, r.registration, r.count) for r in rows]
        self.assertEqual(labels, [("株式会社サンプル商事", VALID_A, 3), ("サンプル青果店", VALID_B, 2)])
        self.assertEqual(rows[0].sums["total"], Decimal(34100))
        self.assertEqual(rows[1].pending, 1)

    def test_grand_total_matches_sum_of_months(self):
        total = core.grand_total(self.records)
        months = core.tally(self.records, "month")
        for key in core.SUM_KEYS:
            self.assertEqual(total.sums[key], sum((r.sums[key] for r in months), Decimal(0)))
        self.assertEqual(total.count, 5)

    def test_money_is_decimal(self):
        for row in core.tally(self.records, "vendor"):
            for value in row.sums.values():
                self.assertIsInstance(value, Decimal)

    def test_empty(self):
        self.assertEqual(core.tally([], "month"), [])
        self.assertEqual(core.grand_total([]).count, 0)


if __name__ == "__main__":
    unittest.main()
