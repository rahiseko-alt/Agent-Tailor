import datetime as dt
import unittest

import support  # noqa: F401
from roumu_jp.logic.kintai import Rules, Shift, calculate, fmt, monthly_summary, period_of

H = 60


def sh(day, start, end, brk=0, person="山田", row=0, **kw):
    return Shift(person, dt.date(2026, 12, day), start * H if start is not None else None,
                 end * H if end is not None else None, brk, row=row, **kw)


class DailyTest(unittest.TestCase):
    def test_eight_hours_no_overtime(self):
        r = calculate([sh(1, 9, 18, 60)])[0]  # 火曜
        self.assertEqual((r.worked, r.regular, r.inside, r.daily_ot), (480, 480, 0, 0))

    def test_daily_overtime(self):
        r = calculate([sh(1, 9, 20, 60)])[0]
        self.assertEqual((r.regular, r.daily_ot), (480, 120))

    def test_prescribed_seven_hours_gives_inside_overtime(self):
        r = calculate([sh(1, 9, 19, 60)], Rules(prescribed_minutes=420))[0]
        self.assertEqual((r.regular, r.inside, r.daily_ot), (420, 60, 60))

    def test_night(self):
        r = calculate([sh(1, 13, 23, 60)])[0]
        self.assertEqual(r.night, 60)
        self.assertEqual(r.daily_ot, 60)
        self.assertEqual(r.night_ot, 60)

    def test_same_start_and_end_is_flagged_not_24h(self):
        r = calculate([sh(1, 9, 9, 0)])[0]
        self.assertTrue(r.skipped)
        self.assertEqual(r.worked, 0)
        self.assertTrue(any("出勤と退勤が同じ時刻" in n for n in r.notes))

    def test_overnight_counts_on_start_day(self):
        r = calculate([sh(1, 20, 5, 60)])[0]  # 20時〜翌5時、休憩1時間
        self.assertEqual(r.worked, 480)
        # 22〜5時の7時間から、勤務の中ほど（0時〜1時）に置いた休憩の1時間を引く
        self.assertEqual(r.night, 360)
        self.assertTrue(any("休憩の時刻が無い" in n for n in r.notes))
        self.assertIn("日をまたぐ勤務（始業日の勤務として集計）", r.notes)

    def test_25_hour_notation(self):
        r = calculate([sh(1, 18, 26, 0)])[0]  # 18:00〜26:00
        self.assertEqual(r.worked, 480)
        self.assertEqual(r.night, 240)

    def test_break_shortage(self):
        r = calculate([sh(1, 9, 17, 30)])[0]
        self.assertTrue(any("45分" in n for n in r.notes))
        r = calculate([sh(1, 9, 19, 45)])[0]
        self.assertTrue(any("60分" in n for n in r.notes))

    def test_missing_punch_is_flagged_and_skipped(self):
        r = calculate([sh(1, 9, None)])[0]
        self.assertTrue(r.skipped)
        self.assertIn("打刻漏れ", r.notes[0])

    def test_day_off_rows_are_skipped_quietly(self):
        r = calculate([sh(1, None, None)])[0]
        self.assertTrue(r.skipped)
        self.assertEqual(r.notes, [])

    def test_duplicate(self):
        rs = calculate([sh(1, 9, 18, 60, row=2), sh(1, 9, 18, 60, row=3)])
        self.assertFalse(rs[0].skipped)
        self.assertTrue(rs[1].skipped)
        self.assertIn("2行目", rs[1].notes[0])

    def test_break_longer_than_shift(self):
        r = calculate([sh(1, 9, 10, 90)])[0]
        self.assertTrue(r.skipped)

    def test_break_times_given(self):
        r = calculate([sh(1, 13, 24, 0, break_start=22 * H, break_end=23 * H)])[0]
        self.assertEqual(r.worked, 600)
        self.assertEqual(r.night, 60)  # 23〜24時だけ

    def test_split_shift_same_day_sums(self):
        rs = calculate([sh(1, 8, 12), sh(1, 13, 19)])
        self.assertEqual(rs[0].regular, 240)
        self.assertEqual((rs[1].regular, rs[1].daily_ot), (240, 120))


class HolidayTest(unittest.TestCase):
    def test_sunday_is_legal_holiday(self):
        r = calculate([sh(6, 9, 18, 60)])[0]  # 2026-12-06 は日曜
        self.assertEqual((r.holiday, r.regular, r.daily_ot), (480, 0, 0))

    def test_saturday_counts_for_week(self):
        r = calculate([sh(5, 9, 18, 60)])[0]  # 土曜は所定休日。法定休日ではない
        self.assertEqual(r.holiday, 0)
        self.assertEqual(r.regular, 480)

    def test_saturday_night_into_sunday(self):
        r = calculate([sh(5, 20, 2, 0)])[0]  # 土20時〜日2時
        self.assertEqual(r.holiday, 120)
        self.assertEqual(r.regular, 240)
        self.assertEqual(r.night_holiday, 120)
        self.assertTrue(any("法定休日の0時" in n for n in r.notes))

    def test_no_legal_holiday_setting(self):
        r = calculate([sh(6, 9, 18, 60)], Rules(legal_holiday_weekday=None))[0]
        self.assertEqual(r.holiday, 0)


class WeeklyTest(unittest.TestCase):
    def test_week_40_hours(self):
        # 日曜始まり。12/6(日)〜12/12(土)。月〜土 8時間ずつ = 48時間 → 土曜の8時間が週の時間外
        rs = calculate([sh(d, 9, 18, 60) for d in range(7, 13)])
        self.assertEqual(sum(r.weekly_ot for r in rs), 480)
        self.assertEqual(rs[-1].weekly_ot, 480)

    def test_daily_ot_not_double_counted_in_week(self):
        # 月〜金 10時間（日の時間外 2時間ずつ）、土 8時間 → 週の所定内は 40+8=48 → 8時間が週の時間外
        rs = calculate([sh(d, 9, 20, 60) for d in range(7, 12)] + [sh(12, 9, 18, 60)])
        self.assertEqual(sum(r.daily_ot for r in rs), 600)
        self.assertEqual(sum(r.weekly_ot for r in rs), 480)

    def test_special_44(self):
        rs = calculate([sh(d, 9, 18, 60) for d in range(7, 13)], Rules(weekly_limit_minutes=2640))
        self.assertEqual(sum(r.weekly_ot for r in rs), 240)

    def test_edge_week_note(self):
        rs = calculate([sh(1, 9, 18, 60)])
        self.assertTrue(any("期間の外" in n for n in rs[0].notes))

    def test_full_week_has_no_edge_note(self):
        rs = calculate([sh(d, 9, 18, 60) for d in range(6, 13)])
        self.assertFalse(any("期間の外" in n for r in rs for n in r.notes))


class MonthlyTest(unittest.TestCase):
    def test_over_60(self):
        # 平日 毎日 13時間（休憩1）→ 日の時間外 4時間 × 22日 = 88時間 → 28時間が60時間超
        days = [d for d in range(1, 32) if dt.date(2026, 12, d).weekday() < 5]
        rs = calculate([sh(d, 8, 22, 60) for d in days])
        ot = sum(r.overtime for r in rs)
        self.assertEqual(sum(r.over60 for r in rs), max(0, ot - 3600))
        self.assertGreater(sum(r.over60 for r in rs), 0)

    def test_holiday_not_in_60(self):
        rs = calculate([sh(6, 8, 23, 60)])  # 日曜 14時間
        self.assertEqual(rs[0].over60, 0)
        self.assertEqual(rs[0].overtime, 0)

    def test_summary(self):
        rs = calculate([sh(1, 9, 20, 60), sh(2, 9, 18, 60), sh(3, 9, None)])
        m = monthly_summary(rs)[0]
        self.assertEqual(m.days, 2)
        self.assertEqual(m.overtime, 120)
        self.assertGreaterEqual(m.notes, 1)

    def test_closing_day_20(self):
        r = Rules(closing_day=20)
        self.assertEqual(period_of(dt.date(2026, 12, 20), r), (dt.date(2026, 11, 21), dt.date(2026, 12, 20)))
        self.assertEqual(period_of(dt.date(2026, 12, 21), r), (dt.date(2026, 12, 21), dt.date(2027, 1, 20)))
        self.assertEqual(period_of(dt.date(2026, 1, 5), r), (dt.date(2025, 12, 21), dt.date(2026, 1, 20)))

    def test_closing_end_of_month(self):
        self.assertEqual(period_of(dt.date(2026, 2, 10), Rules()), (dt.date(2026, 2, 1), dt.date(2026, 2, 28)))

    def test_fmt(self):
        self.assertEqual(fmt(450), "7:30")
        self.assertEqual(fmt(450, "decimal"), "7.50")
        self.assertEqual(fmt(1, "decimal"), "0.02")


if __name__ == "__main__":
    unittest.main()
