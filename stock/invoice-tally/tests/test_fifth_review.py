"""5回目のレビュー（2026-12-04）で直した点の再発防止。

指摘: 登録番号の無い書類 r が、同じ名前で登録番号の違う p（A）と q（B）の両方と同じ請求書番号のとき、
r を介して p と q が1つの「重複」の組にまとめられ、別の取引先の q を外させるおそれがあった。
"""
import unittest
from decimal import Decimal

from helpers import VALID_A, VALID_B, core, record


def three_documents(q_total="11,000"):
    p = record(source_file="p.pdf", invoice_number="1")
    if q_total == "11,000":
        q = record(source_file="q.pdf", registration_number=VALID_B, invoice_number="1")
    else:
        q = record(source_file="q.pdf", registration_number=VALID_B, invoice_number="1",
                   rate10_amount="20,000", rate10_tax="2,000", total="22,000")
    r = record(source_file="r.pdf", registration_number=None, invoice_number="1")
    return p, q, r


def files(d):
    return {x.source_file for x in d.records}


class NoRegistrationDoesNotJoinTwoNumbers(unittest.TestCase):

    def check(self, records):
        found = core.find_duplicates(records)
        sure = [files(d) for d in found if d.level == core.DUP_SURE]
        # p と q（登録番号が違う）は、同じ「重複」の組に入らない
        for group in sure:
            self.assertFalse({"p.pdf", "q.pdf"} <= group, group)
        maybe = [d for d in found if d.level == core.DUP_MAYBE]
        pairs = [files(d) for d in maybe]
        self.assertIn({"p.pdf", "r.pdf"}, pairs)
        self.assertIn({"q.pdf", "r.pdf"}, pairs)
        for d in maybe:
            if "r.pdf" in files(d):
                self.assertIn("どちらか", d.reason)
                self.assertIn(VALID_A, d.reason)
                self.assertIn(VALID_B, d.reason)
        return found

    def test_different_totals(self):
        self.check(list(three_documents("22,000")))

    def test_same_totals(self):
        self.check(list(three_documents()))

    def test_order_does_not_matter(self):
        p, q, r = three_documents("22,000")
        self.check([r, q, p])

    def test_everything_held_no_double_count(self):
        records = list(three_documents("22,000"))
        core.mark_duplicates(core.find_duplicates(records))
        total = core.grand_total(records)
        self.assertEqual(total.sums["total"], Decimal(0))
        self.assertEqual(total.held, 3)

    def test_excluding_r_resolves_both(self):
        p, q, r = three_documents("22,000")
        r.excluded = True
        found = core.find_duplicates([p, q, r])
        self.assertTrue(all(d.resolved for d in found if "r.pdf" in files(d)))

    def test_two_unregistered_copies_still_do_not_join(self):
        p, q, r = three_documents("22,000")
        r2 = record(source_file="r2.pdf", registration_number=None, invoice_number="1")
        found = core.find_duplicates([p, q, r, r2])
        for d in found:
            if d.level == core.DUP_SURE:
                self.assertFalse({"p.pdf", "q.pdf"} <= files(d))

    def test_single_number_still_sure(self):
        # 同じ名前に登録番号が2つでも、r と同じ番号の書類が片方の番号だけなら、これまでどおり「重複」
        p = record(source_file="p.pdf", invoice_number="1")
        q = record(source_file="q.pdf", registration_number=VALID_B, invoice_number="2",
                   rate10_amount="20,000", rate10_tax="2,000", total="22,000")
        r = record(source_file="r.pdf", registration_number=None, invoice_number="1")
        found = core.find_duplicates([p, q, r])
        self.assertIn({"p.pdf", "r.pdf"}, [files(d) for d in found if d.level == core.DUP_SURE])


if __name__ == "__main__":
    unittest.main()


class AliasLinkedRegistrationCountsAsOne(unittest.TestCase):
    """6回目のレビュー: 番号の無い書類でも、別の名前で番号 A に結びついていれば A として数える。"""

    def test_alias_with_single_registration_is_normal_duplicate(self):
        p = record(source_file="p.pdf", invoice_number="1")
        q = record(source_file="q.pdf", registration_number=VALID_B, invoice_number="2")
        r = record(source_file="r.pdf", registration_number=None, invoice_number="1")
        s2 = record(source_file="s2.pdf", vendor_name="株式会社別名", registration_number=None, invoice_number="1")
        s = record(source_file="s.pdf", vendor_name="株式会社別名", invoice_number="9")
        found = core.find_duplicates([p, q, r, s2, s])
        for d in found:
            self.assertNotIn("TNone", d.reason)
        sure = [files(d) for d in found if d.level == core.DUP_SURE]
        self.assertTrue(any({"p.pdf", "r.pdf"} <= g for g in sure), sure)
        self.assertFalse(any("q.pdf" in g for g in sure), sure)
