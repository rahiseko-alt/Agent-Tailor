"""税率ごとの消費税額と合計の検算（端数処理は1枚・1税率につき1回、切り捨て・四捨五入・切り上げのどれでもよい）。"""
import unittest
from decimal import Decimal

from helpers import core, levels, messages, record


class NTAExamples(unittest.TestCase):
    def test_qa57_tax_included_invoice(self):
        # 国税庁 インボイス Q&A 問57 の記載例:
        # 10%対象 60,000円（税込）→ 5,454円、8%対象 40,000円 → 2,962円、合計 100,000円
        rec = record(price_basis="税込", rate10_amount="60,000", rate10_tax="5,454",
                     rate8_amount="40,000", rate8_tax="2,962", total="100,000")
        self.assertEqual(rec.result, core.RESULT_OK, messages(rec))
        self.assertEqual(rec.nums["net10"], Decimal(54546))
        self.assertEqual(rec.nums["net8"], Decimal(37038))

    def test_qa59_receipt_tax_excluded(self):
        # 国税庁 インボイス Q&A 問59 の記載例①: 税抜 10%対象 745円・消費税 74円、8%対象 120円・消費税 9円、合計 948円
        rec = record(doc_type="レシート", price_basis="税抜", rate10_amount="745", rate10_tax="74",
                     rate8_amount="120", rate8_tax="9", total="948")
        self.assertEqual(rec.result, core.RESULT_OK, messages(rec))


class Rounding(unittest.TestCase):
    def test_any_of_three_methods_is_accepted(self):
        # 12,345 × 10% = 1,234.5 → 切り捨て 1,234、四捨五入・切り上げ 1,235
        for tax, total in (("1,234", "13,579"), ("1,235", "13,580")):
            with self.subTest(tax=tax):
                rec = record(rate10_amount="12,345", rate10_tax=tax, total=total)
                self.assertEqual(rec.result, core.RESULT_OK, messages(rec))

    def test_more_than_one_rounding_is_an_error(self):
        rec = record(rate10_amount="12,345", rate10_tax="1,236", total="13,581")
        self.assertIn(core.ERROR, levels(rec))
        self.assertIn("切り捨てなら 1,234円・四捨五入なら 1,235円・切り上げなら 1,235円", messages(rec, core.ERROR)[0])

    def test_reduced_rate_rounding(self):
        # 1,001 × 8% = 80.08 → 80（切り捨て・四捨五入）、81（切り上げ）
        for tax, ok in (("80", True), ("81", True), ("82", False), ("79", False)):
            with self.subTest(tax=tax):
                rec = record(rate10_amount=None, rate10_tax=None, rate8_amount="1,001", rate8_tax=tax,
                             total=str(1001 + int(tax)))
                self.assertEqual(core.ERROR not in levels(rec), ok, messages(rec))

    def test_exact_amount_allows_no_difference(self):
        self.assertEqual(record(rate10_amount="10,000", rate10_tax="1,000", total="11,000").result, core.RESULT_OK)
        rec = record(rate10_amount="10,000", rate10_tax="1,001", total="11,001")
        self.assertIn(core.ERROR, levels(rec))

    def test_tax_included_rounding(self):
        # 1,000円（税込・10%）→ 1000×10/110 = 90.9… → 90 か 91
        for tax, ok in (("90", True), ("91", True), ("92", False)):
            with self.subTest(tax=tax):
                rec = record(price_basis="税込", rate10_amount="1,000", rate10_tax=tax, total="1,000")
                self.assertEqual(core.ERROR not in levels(rec), ok, messages(rec))

    def test_per_item_rounding_is_detected(self):
        # 商品ごとに端数処理して足すと（認められていない）、1円を超えてずれることがある
        # 105円×10品（10%・税抜）: 1回なら 1,050×10% = 105円。商品ごとに切り上げると 11円×10 = 110円（不合格）
        rec = record(rate10_amount="1,050", rate10_tax="110", total="1,160")
        self.assertIn(core.ERROR, levels(rec))
        self.assertIn("商品ごとの端数処理", messages(rec, core.ERROR)[0])

    def test_negative_amounts_for_returns(self):
        rec = record(rate10_amount="△1,000", rate10_tax="-100", total="-1,100")
        self.assertEqual(rec.result, core.RESULT_OK, messages(rec))
        self.assertEqual(rec.nums["total"], Decimal(-1100))


class MixedAndTotals(unittest.TestCase):
    def test_mixed_receipt_tax_included(self):
        rec = record(doc_type="レシート", price_basis="税込", rate10_amount="1,100", rate10_tax="100",
                     rate8_amount="540", rate8_tax="40", total="1,640")
        self.assertEqual(rec.result, core.RESULT_OK, messages(rec))
        self.assertEqual((rec.nums["net10"], rec.nums["tax10"], rec.nums["net8"], rec.nums["tax8"]),
                         (Decimal(1000), Decimal(100), Decimal(500), Decimal(40)))

    def test_mixed_with_non_taxable(self):
        rec = record(rate10_amount="10,000", rate10_tax="1,000", rate8_amount="5,000", rate8_tax="400",
                     non_taxable_amount="1,200", total="17,600")
        self.assertEqual(rec.result, core.RESULT_OK, messages(rec))

    def test_total_mismatch(self):
        rec = record(rate10_amount="10,000", rate10_tax="1,000", total="11,100")
        self.assertIn(core.ERROR, levels(rec))
        self.assertIn("差 100円", messages(rec, core.ERROR)[0])

    def test_rates_swapped(self):
        # 8% の品を 10% と書き違えると税額が合わない
        rec = record(rate10_amount="1,000", rate10_tax="80", total="1,080")
        self.assertIn(core.ERROR, levels(rec))

    def test_tax_not_written_is_computed_and_noted(self):
        # 適格簡易請求書（レシート）は税率だけで税額を書かないことがある
        rec = record(doc_type="レシート", price_basis="税込", rate10_amount="1,000", rate10_tax=None, total="1,000")
        self.assertEqual(rec.result, core.RESULT_OK)
        self.assertEqual(rec.nums["tax10"], Decimal(90))
        self.assertIn(core.NOTE, levels(rec))

    def test_unreadable_tax_is_never_guessed(self):
        rec = record(rate10_amount="12,345", rate10_tax="【要確認】", total="13,579")
        self.assertEqual(rec.result, core.CHECK)
        self.assertFalse(rec.complete)
        self.assertIsNone(rec.nums["tax10"])
        self.assertIn("tax10", rec.unknown)
        self.assertEqual(core.record_row(rec)[core.CSV_COLUMNS.index("10%消費税")], core.UNREADABLE)

    def test_unreadable_total(self):
        rec = record(total="【要確認】")
        self.assertEqual(rec.result, core.CHECK)
        self.assertFalse(rec.complete)
        self.assertIn("計算すると 11,000円", messages(rec, core.CHECK)[0])

    def test_total_only_cannot_be_split(self):
        rec = record(rate10_amount=None, rate10_tax=None, total="3,300")
        self.assertEqual(rec.result, core.CHECK)
        self.assertFalse(rec.complete)

    def test_unparsable_amount_becomes_check(self):
        rec = record(total="一万一千円")
        self.assertEqual(rec.result, core.CHECK)
        self.assertFalse(rec.complete)

    def test_basis_inferred_when_missing(self):
        rec = record(price_basis=None, rate10_amount="1,100", rate10_tax="100", total="1,100")
        self.assertEqual(rec.basis, core.BASIS_INCLUDED)
        self.assertEqual(rec.result, core.RESULT_OK)
        self.assertIn(core.NOTE, levels(rec))

    def test_basis_synonyms(self):
        self.assertEqual(record(price_basis="外税").basis, core.BASIS_EXCLUDED)
        self.assertEqual(record(price_basis="内税", total="10,000").basis, core.BASIS_INCLUDED)

    def test_basis_undecidable(self):
        rec = record(price_basis=None, rate10_amount="1,000", rate10_tax="100", total="1,050")
        self.assertEqual(rec.basis, "")
        self.assertEqual(rec.result, core.CHECK)
        self.assertFalse(rec.complete)
        row = core.record_row(rec)
        self.assertEqual(row[core.CSV_COLUMNS.index("10%対象（税抜）")], core.UNREADABLE)
        self.assertEqual(row[core.CSV_COLUMNS.index("10%消費税")], "100")
        self.assertEqual(row[core.CSV_COLUMNS.index("8%対象（軽減・税抜）")], "")
        self.assertEqual(row[core.CSV_COLUMNS.index("合計（税込）")], "1050")


class Withholding(unittest.TestCase):
    def test_withholding_matches(self):
        rec = record(rate10_amount="100,000", rate10_tax="10,000", total="110,000",
                     withholding_tax="10,210", amount_due="99,790")
        self.assertEqual(rec.result, core.RESULT_OK, messages(rec))

    def test_withholding_mismatch(self):
        rec = record(rate10_amount="100,000", rate10_tax="10,000", total="110,000",
                     withholding_tax="10,210", amount_due="99,000")
        self.assertIn(core.ERROR, levels(rec))

    def test_amount_due_without_withholding(self):
        rec = record(amount_due="9,979")
        self.assertEqual(rec.result, core.CHECK)


class OtherFields(unittest.TestCase):
    def test_missing_registration_number(self):
        rec = record(registration_number=None)
        self.assertEqual(rec.result, core.CHECK)
        self.assertIn("免税事業者", messages(rec)[0])

    def test_future_date(self):
        rec = record(issue_date="令和9年1月5日")
        self.assertEqual(rec.result, core.CHECK)

    def test_due_before_issue(self):
        rec = record(issue_date="2026-11-01", due_date="2026-10-31")
        self.assertEqual(rec.result, core.CHECK)

    def test_missing_issue_date(self):
        rec = record(issue_date=None)
        self.assertIn("発行日がありません", messages(rec))

    def test_vendor_name_kept_as_written(self):
        rec = record(vendor_name="㈱サンプル　商事")
        self.assertEqual(core.record_row(rec)[core.CSV_COLUMNS.index("取引先名")], "㈱サンプル　商事")


if __name__ == "__main__":
    unittest.main()
