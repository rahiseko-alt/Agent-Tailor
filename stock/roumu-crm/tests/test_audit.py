"""外のレビュー（R03〜R11）で見つかった誤りを守るテスト。"""
import datetime as dt
import unittest

import support  # noqa: F401
from roumu_jp.logic import csvin, employees, kintai, saburoku, yukyu
from roumu_jp.logic.kintai import Shift, calculate, monthly_summary

D = dt.date
H = 60


def sh(day, start, end, brk=0, person="山田", row=0, month=12):
    return Shift(person, D(2026, month, day), start * H if start is not None else None,
                 end * H if end is not None else None, brk, row=row)


class OverlapTest(unittest.TestCase):
    """R05: 同じ人の勤務が重なったら、重なった分は1回だけ数える。"""

    def test_overlap_counted_once(self):
        rs = calculate([sh(1, 9, 18, row=2), sh(1, 17, 20, row=3)])  # 9〜20時 = 11時間
        self.assertEqual(sum(r.worked for r in rs), 660)
        self.assertEqual(sum(r.regular for r in rs), 480)
        self.assertEqual(sum(r.daily_ot for r in rs), 180)
        self.assertTrue(any("重なって" in n for r in rs for n in r.notes))

    def test_contained_shift_adds_nothing(self):
        rs = calculate([sh(1, 9, 18, row=2), sh(1, 10, 12, row=3)])
        self.assertEqual(sum(r.worked for r in rs), 540)
        self.assertEqual(sum(r.daily_ot for r in rs), 60)

    def test_other_person_is_not_overlap(self):
        rs = calculate([sh(1, 9, 18), sh(1, 9, 18, person="佐藤")])
        self.assertEqual(sum(r.worked for r in rs), 1080)
        self.assertFalse(any("重なって" in n for r in rs for n in r.notes))


class IncompleteTest(unittest.TestCase):
    """R06: 打刻漏れ・読めない行のある月は、欠けの数を持つ。"""

    def test_missing_punch_marks_month(self):
        rs = calculate([sh(1, 9, 18, 60), sh(2, 9, None)])
        m = monthly_summary(rs)[0]
        self.assertEqual(m.incomplete, 1)

    def test_duplicate_is_not_incomplete(self):
        rs = calculate([sh(1, 9, 18, 60, row=2), sh(1, 9, 18, 60, row=3)])
        self.assertEqual(monthly_summary(rs)[0].incomplete, 0)

    def test_unreadable_rows(self):
        rs = calculate([sh(1, 9, 18, 60), sh(1, 9, 18, 60, person="佐藤"), sh(1, 9, 18, 60, person="鈴木", month=11)])
        ms = monthly_summary(rs, unreadable=[("山田", D(2026, 12, 9)), ("佐藤", None), (None, None)])
        by = {(m.person, m.period[1].month): m.incomplete for m in ms}
        self.assertEqual(by[("山田", 12)], 2)  # 自分の行1つと、誰の行かわからない1つ
        self.assertEqual(by[("佐藤", 12)], 2)  # 日付のわからない自分の行と、誰のかわからない行
        self.assertEqual(by[("鈴木", 11)], 1)

    def test_unreadable_rows_in_csv_keep_person_and_date(self):
        text = "氏名,日付,出勤,退勤\n山田,2026/12/01,9:00,18:00\n山田,2026/12/02,9:75,18:00\n,2026/12/03,9:00,18:00\n佐藤,2026/02/30,9:00,18:00\n"
        shifts, errors, meta = csvin.to_shifts(text)
        self.assertEqual([e[0] for e in errors], [3, 4, 5])
        self.assertEqual(meta["error_rows"], [(3, "山田", D(2026, 12, 2)), (4, None, D(2026, 12, 3)), (5, "佐藤", None)])


class CsvLimitTest(unittest.TestCase):
    """R09: ありえない日付は行の誤りにする。R11: 大きすぎる入力は止める。"""

    def test_invalid_date_is_row_error(self):
        with self.assertRaises(csvin.CsvError):
            csvin.parse_date("2026/02/30")
        with self.assertRaises(csvin.CsvError):
            csvin.parse_date("20261332")
        with self.assertRaises(csvin.CsvError):
            csvin.parse_date("2/30", 2026)
        shifts, errors, _ = csvin.to_shifts("氏名,日付,出勤,退勤\n山田,2026/02/30,9:00,18:00\n山田,2026/03/02,9:00,18:00\n")
        self.assertEqual(len(shifts), 1)
        self.assertEqual(errors[0][0], 2)
        self.assertIn("2026/02/30", errors[0][1])

    def test_too_many_rows(self):
        old = csvin.MAX_ROWS
        csvin.MAX_ROWS = 2
        try:
            with self.assertRaises(csvin.CsvError) as c:
                csvin.to_shifts("氏名,日付,出勤,退勤\n" + "山田,2026/12/01,9:00,18:00\n" * 3)
            self.assertIn("行", str(c.exception))
            csvin.to_shifts("氏名,日付,出勤,退勤\n" + "山田,2026/12/01,9:00,18:00\n" * 2)
        finally:
            csvin.MAX_ROWS = old

    def test_total_minutes_cap(self):
        old = kintai.MAX_TOTAL_MINUTES
        kintai.MAX_TOTAL_MINUTES = 9 * 60 * 2
        try:
            shifts, _, _ = csvin.to_shifts("氏名,日付,出勤,退勤\n" + "山田,2026/12/0%d,9:00,18:00\n" * 3 % (1, 2, 3))
            with self.assertRaises(kintai.KintaiError) as c:
                kintai.calculate(shifts)
            self.assertIn("時間の合計", str(c.exception))
            kintai.calculate(shifts[:2])
        finally:
            kintai.MAX_TOTAL_MINUTES = old

    def test_total_minutes_counts_24h_and_overnight(self):
        shifts, _, _ = csvin.to_shifts("氏名,日付,出勤,退勤\n山田,2026/12/01,9:00,33:00\n山田,2026/12/02,22:00,6:00\n")
        self.assertEqual(kintai.total_minutes(shifts), 24 * 60 + 8 * 60)

    def test_at_row_cap_finishes_in_time(self):
        """上限ちょうど（1万行・1日8時間）でも、画面のボタンの待ち時間（約120秒）より十分早く終わる。"""
        import time
        rows = ["氏名,日付,出勤,退勤,休憩"] + ["社員%03d,2026/%02d/%02d,9:00,18:00,60" % (
            i % 400, 1 + (i // 400) % 12, 1 + i % 28) for i in range(csvin.MAX_ROWS)]
        t = time.time()
        shifts, errors, _ = csvin.to_shifts("\n".join(rows) + "\n")
        kintai.monthly_summary(kintai.calculate(shifts), kintai.Rules())
        self.assertEqual(len(shifts), csvin.MAX_ROWS)
        self.assertLess(time.time() - t, 60)
        self.assertLessEqual(kintai.total_minutes(shifts), kintai.MAX_TOTAL_MINUTES)

    def test_too_large(self):
        old = csvin.MAX_BYTES
        csvin.MAX_BYTES = 10
        try:
            with self.assertRaises(csvin.CsvError):
                csvin.to_shifts(b"a" * 11)
            with self.assertRaises(csvin.CsvError):
                csvin.check_size(11)
        finally:
            csvin.MAX_BYTES = old
        self.assertEqual(csvin.MAX_ROWS, 10000)
        self.assertEqual(csvin.MAX_BYTES, 10 * 1024 * 1024)


class EmployeeMapTest(unittest.TestCase):
    """R10: 同じ名前・同じ社員番号の社員が複数いたら、どれにも結び付けない。"""

    def test_unique(self):
        m, amb = employees.build_map([("HR-1", "山田 太郎", "E001"), ("HR-2", "佐藤　花子", None)])
        self.assertEqual(m, {"山田 太郎": "HR-1", "E001": "HR-1", "佐藤 花子": "HR-2"})
        self.assertEqual(amb, set())

    def test_duplicate_name(self):
        m, amb = employees.build_map([("HR-1", "山田 太郎", "E001"), ("HR-2", "山田 太郎", "E002")])
        self.assertNotIn("山田 太郎", m)
        self.assertEqual(m["E001"], "HR-1")
        self.assertEqual(amb, {"山田 太郎"})

    def test_duplicate_code(self):
        m, amb = employees.build_map([("HR-1", "山田", " E001 "), ("HR-2", "佐藤", "E001")])
        self.assertNotIn("E001", m)
        self.assertEqual(amb, {"E001"})


class SaburokuLawTest(unittest.TestCase):
    """R04: 協定の設定が法律の上限を超えていたら、法律の上限で確かめる。データの無い月は平均を出さない。"""

    def test_clamp(self):
        a, msgs = saburoku.clamp(saburoku.Agreement(monthly_limit=50 * H, yearly_limit=400 * H, special=True,
                                                    special_yearly_limit=800 * H, special_times=8,
                                                    special_monthly_limit=100 * H))
        self.assertEqual((a.monthly_limit, a.yearly_limit, a.special_yearly_limit, a.special_times, a.special_monthly_limit),
                         (45 * H, 360 * H, 720 * H, 6, 0))
        self.assertEqual(len(msgs), 5)
        self.assertTrue(all("法律の上限" in m for m in msgs))

    def test_clamp_keeps_lawful(self):
        a, msgs = saburoku.clamp(saburoku.Agreement(special=True, special_monthly_limit=80 * H))
        self.assertEqual(msgs, [])
        self.assertEqual(a.special_monthly_limit, 80 * H)

    def test_check_uses_statutory_cap(self):
        a = saburoku.Agreement(special=True, special_yearly_limit=800 * H, special_times=8)
        f = saburoku.check([("%d月" % (i + 1), 70 * H, 0) for i in range(11)], a)
        self.assertTrue(any(x.month is None and "法律の上限を超えています" in x.message for x in f))
        self.assertTrue(any("年6回を超えた" in x.message for x in f))
        self.assertTrue(any("年の上限（720:00）" in x.message for x in f))

    def test_non_special_cap(self):
        f = saburoku.check([("1月", 50 * H, 0)], saburoku.Agreement(monthly_limit=60 * H))
        self.assertTrue(any(x.level == "違反" and "45:00" in x.message for x in f))

    def months(self, *items):
        return [(str(D(y, m, 28)), o * H, h * H, D(y, m, 28)) for (y, m, o, h) in items]

    def test_consecutive_with_dates(self):
        f = saburoku.check(self.months((2026, 4, 85, 0), (2026, 5, 80, 0)), saburoku.Agreement(special=True))
        self.assertTrue(any("2か月平均" in x.message for x in f))

    def test_gap_is_not_treated_as_consecutive(self):
        f = saburoku.check(self.months((2026, 4, 85, 0), (2026, 6, 80, 0)), saburoku.Agreement(special=True))
        self.assertFalse(any("平均が80時間を超える" in x.message for x in f))
        gap = [x for x in f if "データの無い月" in x.message]
        self.assertEqual([x.month for x in gap], [str(D(2026, 6, 28))])
        self.assertEqual(gap[0].level, "注意")
        self.assertIn("2026年5月", gap[0].message)

    def test_gap_but_already_over(self):
        # 欠けた月を0と見ても80時間を超えるなら、違反と言える
        f = saburoku.check(self.months((2026, 4, 99, 0), (2026, 6, 99, 62)), saburoku.Agreement(special=True))
        self.assertTrue(any(x.level == "違反" and "2か月平均" in x.message for x in f))

    def test_before_first_month_is_not_gap(self):
        f = saburoku.check(self.months((2026, 4, 30, 0), (2026, 5, 30, 0)))
        self.assertFalse(any("データの無い月" in x.message for x in f))

    def test_prior_with_gap(self):
        prior = self.months((2026, 1, 85, 0))
        f = saburoku.check(self.months((2026, 4, 85, 0)), saburoku.Agreement(special=True), prior=prior)
        self.assertTrue(any("データの無い月" in x.message for x in f))


class YukyuTakenTest(unittest.TestCase):
    """R03: 基準日より後の休暇は「取得」に数えず「予定」に出す。"""

    def test_clip_to_grant_period(self):
        """付与日（4/1）をまたぐ 3/30〜4/3 の5日は、前の期間に2日・今の期間に3日（休日を除く数え方を渡したとき）。"""
        apps = [(D(2026, 3, 30), D(2026, 4, 3), 5)]
        count = lambda a, b: (b - a).days + 1
        self.assertEqual(yukyu.clip_to_period(apps, D(2026, 4, 1), D(2027, 3, 31), count), [(D(2026, 4, 1), D(2026, 4, 3), 3.0)])
        self.assertEqual(yukyu.clip_to_period(apps, D(2025, 4, 1), D(2026, 3, 31), count), [(D(2026, 3, 30), D(2026, 3, 31), 2.0)])
        # 数えられないときは暦の割合で切り捨て（前の期間 2/5×5=2、今の期間 3/5×5=3）
        self.assertEqual(yukyu.clip_to_period(apps, D(2026, 4, 1), D(2027, 3, 31), lambda a, b: None)[0][2], 3.0)
        # 期間の外の休暇は入らない
        self.assertEqual(yukyu.clip_to_period(apps, D(2027, 4, 1), D(2028, 3, 31)), [])

    def test_split_falls_back_when_count_fails(self):
        self.assertEqual(yukyu.split_taken([(D(2026, 12, 3), D(2026, 12, 6), 4)], D(2026, 12, 4), lambda a, b: None), (2, 2))

    def test_split(self):
        apps = [(D(2026, 11, 2), D(2026, 11, 3), 2), (D(2027, 1, 12), D(2027, 1, 13), 2),
                (D(2026, 12, 3), D(2026, 12, 7), 3)]
        taken, planned = yukyu.split_taken(apps, D(2026, 12, 4), count_days=lambda a, b: 2)
        self.assertEqual((taken, planned), (4, 3))

    def test_split_without_counter_uses_calendar_ratio(self):
        taken, planned = yukyu.split_taken([(D(2026, 12, 3), D(2026, 12, 6), 4)], D(2026, 12, 4))
        self.assertEqual((taken, planned), (2, 2))

    def test_split_half_rounding(self):
        taken, planned = yukyu.split_taken([(D(2026, 12, 1), D(2026, 12, 3), 3)], D(2026, 12, 1))
        self.assertEqual((taken, planned), (1, 2))

    def test_as_of_day_counts(self):
        self.assertEqual(yukyu.split_taken([(D(2026, 12, 4), D(2026, 12, 4), 1)], D(2026, 12, 4)), (1, 0))
        self.assertEqual(yukyu.split_taken([(D(2026, 12, 5), D(2026, 12, 5), 1)], D(2026, 12, 4)), (0, 1))

    def test_future_leave_does_not_achieve(self):
        taken, planned = yukyu.split_taken([(D(2027, 1, 4), D(2027, 1, 8), 5)], D(2026, 12, 4))
        self.assertEqual(yukyu.five_day_check(D(2026, 4, 1), 10, taken, D(2026, 12, 4))[0], "あと5日")


class YukyuPreviousTest(unittest.TestCase):
    """R03b: 前の期間の年5日が未達のまま終わったら、それも出す。"""

    def test_previous_unmet(self):
        self.assertEqual(yukyu.previous_status(D(2025, 4, 1), 10, 3, D(2026, 5, 1)), "前の期間 未達（3日／5日）")

    def test_previous_met_or_not_target(self):
        self.assertEqual(yukyu.previous_status(D(2025, 4, 1), 10, 5, D(2026, 5, 1)), "")
        self.assertEqual(yukyu.previous_status(D(2025, 4, 1), 7, 0, D(2026, 5, 1)), "")

    def test_previous_not_ended(self):
        self.assertEqual(yukyu.previous_status(D(2025, 4, 1), 10, 0, D(2026, 3, 31)), "")

    def test_periods(self):
        g = yukyu.grants(D(2024, 10, 1), D(2026, 12, 4), days_per_week=5)
        cur, prev = yukyu.periods(g)
        self.assertEqual(cur, (D(2026, 4, 1), 11, D(2027, 3, 31)))
        self.assertEqual(prev, (D(2025, 4, 1), 10, D(2026, 3, 31)))
        self.assertEqual(yukyu.periods(g[:1]), ((D(2025, 4, 1), 10, D(2026, 3, 31)), None))
        self.assertEqual(yukyu.periods([]), (None, None))


if __name__ == "__main__":
    unittest.main()
