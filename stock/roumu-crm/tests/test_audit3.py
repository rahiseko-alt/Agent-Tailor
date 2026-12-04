"""第3回の品質審査（R05〜R07）で見つかった誤りを守るテスト。"""
import datetime as dt
import unittest

import support  # noqa: F401
from roumu_jp.logic import saburoku, yukyu

D = dt.date
H = 60


def months(*items):
    """(年, 月, 時間外, 休日労働[, 欠け])"""
    return [(str(D(y, m, 28)), o * H, h * H, D(y, m, 28), (rest[0] if rest else 0)) for (y, m, o, h, *rest) in items]


class IncompleteCarriesForwardTest(unittest.TestCase):
    """R06: 欠けのある月は、その月を含む2〜6か月平均と年の累計の確かさにも響く。"""

    def test_average_after_incomplete_month(self):
        f = saburoku.check(months((2026, 4, 40, 0, 2), (2026, 5, 30, 0), (2026, 6, 20, 0)), saburoku.Agreement())
        notes = [x for x in f if "2〜6か月平均80時間以内を確かめきれません" in x.message]
        self.assertEqual([x.month for x in notes], [str(D(2026, 5, 28)), str(D(2026, 6, 28))])
        self.assertTrue(all("2026年4月" in x.message and x.level == "注意" for x in notes))

    def test_violation_still_violation(self):
        # 欠けがあっても、分かっている分だけで80時間を超えるなら違反
        f = saburoku.check(months((2026, 4, 90, 0, 1), (2026, 5, 90, 0)), saburoku.Agreement(special=True))
        may = [x for x in f if x.month == str(D(2026, 5, 28))]
        self.assertTrue(any(x.level == "違反" and "2か月平均" in x.message for x in may))
        self.assertFalse(any("確かめきれません" in x.message for x in may))

    def test_yearly_total_uncertain(self):
        f = saburoku.check(months((2026, 4, 40, 0, 3), (2026, 5, 30, 0)), saburoku.Agreement())
        last = [x for x in f if x.month == str(D(2026, 5, 28)) and "年の累計" in x.message]
        self.assertEqual(len(last), 1)
        self.assertIn("2026年4月", last[0].message)

    def test_special_count_uncertain(self):
        f = saburoku.check(months((2026, 4, 50, 0, 1), (2026, 5, 30, 0)), saburoku.Agreement(special=True))
        self.assertTrue(any("月の上限を超えた回数" in x.message for x in f))

    def test_no_note_without_incomplete(self):
        f = saburoku.check(months((2026, 4, 40, 0), (2026, 5, 30, 0)), saburoku.Agreement())
        self.assertFalse(any("欠け" in x.message for x in f))

    def test_incomplete_prior_month_counts(self):
        prior = months((2026, 3, 40, 0, 1))
        f = saburoku.check(months((2026, 4, 30, 0)), saburoku.Agreement(), prior=prior)
        self.assertTrue(any("2026年3月" in x.message and "確かめきれません" in x.message for x in f))
        # 前の年の欠けは、この年の累計には響かない
        self.assertFalse(any("年の累計" in x.message for x in f))


class PastPeriodsTest(unittest.TestCase):
    """R05: 1つ前より古い期間の未達も消さない（管理簿の保存期間の5年分）。"""

    def test_all_past_periods_within_five_years(self):
        g = yukyu.grants(D(2018, 4, 1), D(2026, 12, 4), 5)
        ps = yukyu.past_periods(g, D(2026, 12, 4))
        self.assertEqual(ps[0][0], D(2025, 10, 1))  # 1つ前
        self.assertEqual(ps[1][0], D(2024, 10, 1))
        self.assertEqual(ps[-1][0], D(2021, 10, 1))  # 期間の終わり 2022-09-30 が5年前（2021-12-04）より後
        self.assertNotIn(D(2020, 10, 1), [p[0] for p in ps])

    def test_old_violation_is_shown(self):
        items = [(D(2025, 10, 1), 20, 5, False), (D(2024, 10, 1), 20, 3, False)]
        text = yukyu.past_summary(items, D(2026, 12, 4))
        self.assertNotIn("前の期間 未達", text)
        self.assertIn("2024-10-01付与の期間 未達（3日／5日）", text)

    def test_not_subject_and_achieved_are_quiet(self):
        items = [(D(2025, 10, 1), 7, 0, False), (D(2024, 10, 1), 20, 5, False)]
        self.assertEqual(yukyu.past_summary(items, D(2026, 12, 4)), "")


class EstimatedLeaveTest(unittest.TestCase):
    """R07: 休日を除いて数えられないときの推定は、年5日の達成に使わない。"""

    def test_clip_marks_estimate(self):
        est = []
        yukyu.clip_to_period([(D(2026, 3, 30), D(2026, 4, 3), 5)], D(2026, 4, 1), D(2027, 3, 31), lambda a, b: None, est)
        self.assertEqual(est, [(D(2026, 3, 30), D(2026, 4, 3))])

    def test_split_marks_estimate(self):
        est = []
        yukyu.split_taken([(D(2026, 12, 3), D(2026, 12, 6), 4)], D(2026, 12, 4), None, est)
        self.assertEqual(len(est), 1)
        est = []
        yukyu.split_taken([(D(2026, 12, 3), D(2026, 12, 6), 4)], D(2026, 12, 4), lambda a, b: 2, est)
        self.assertEqual(est, [])

    def test_estimated_past_period_is_unsure_even_if_achieved(self):
        text = yukyu.past_summary([(D(2025, 10, 1), 20, 5, True)], D(2026, 12, 4))
        self.assertIn("要確認", text)
        self.assertNotIn("未達", text)


if __name__ == "__main__":
    unittest.main()
