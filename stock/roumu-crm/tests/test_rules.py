import datetime as dt
import unittest

import support  # noqa: F401
from roumu_jp.logic import deadlines, holidays, saburoku, yukyu
from roumu_jp.logic.csvin import CsvError, parse_date, parse_minutes, parse_time, safe_cell, to_shifts, write_csv

D = dt.date


class DeadlineTest(unittest.TestCase):
    def test_koyo_shutoku_next_month_10(self):
        self.assertEqual(deadlines.deadline("雇用保険 資格取得届", D(2026, 4, 5)), D(2026, 5, 11))  # 5/10 は日曜

    def test_shaho_shutoku_5_days(self):
        self.assertEqual(deadlines.deadline("健康保険・厚生年金 資格取得届", D(2026, 12, 1)), D(2026, 12, 7))  # 12/5 は土曜
        self.assertEqual(deadlines.deadline("健康保険・厚生年金 資格取得届", D(2026, 12, 7)), D(2026, 12, 11))

    def test_shaho_soshitsu(self):
        # 退職日 12/15 → 喪失日 12/16 → 12/20 は日曜 → 12/21
        self.assertEqual(deadlines.deadline("健康保険・厚生年金 資格喪失届", D(2026, 12, 15)), D(2026, 12, 21))

    def test_koyo_soshitsu(self):
        self.assertEqual(deadlines.deadline("雇用保険 資格喪失届", D(2026, 3, 31)), D(2026, 4, 10))

    def test_santei_moves_to_weekday(self):
        self.assertEqual(deadlines.deadline("健康保険・厚生年金 算定基礎届", D(2027, 1, 1)), D(2027, 7, 12))  # 7/10 は土曜

    def test_year_end_moves(self):
        self.assertEqual(deadlines.deadline("健康保険・厚生年金 賞与支払届", D(2026, 12, 25)), D(2027, 1, 4))

    def test_36_before_start(self):
        self.assertEqual(deadlines.deadline("36協定届", D(2027, 4, 1)), D(2027, 3, 31))
        self.assertEqual(deadlines.deadline("36協定届", D(2026, 12, 7)), D(2026, 12, 4))  # 12/6 日曜 → 前の金曜

    def test_no_deadline(self):
        self.assertIsNone(deadlines.deadline("健康保険・厚生年金 月額変更届", D(2026, 12, 1)))
        self.assertIsNone(deadlines.deadline("その他", D(2026, 12, 1)))

    def test_unknown_kind(self):
        with self.assertRaises(ValueError):
            deadlines.deadline("なにか", D(2026, 1, 1))

    def test_status(self):
        today = D(2026, 12, 4)
        self.assertEqual(deadlines.status_of(D(2026, 12, 3), today, False), "期限切れ（1日過ぎ）")
        self.assertEqual(deadlines.status_of(today, today, False), "今日まで")
        self.assertEqual(deadlines.status_of(D(2026, 12, 7), today, False), "あと3日")
        self.assertEqual(deadlines.status_of(D(2026, 12, 3), today, True), "完了")


class HolidayTest(unittest.TestCase):
    def test_known(self):
        self.assertTrue(holidays.is_holiday(D(2026, 11, 23)))
        self.assertFalse(holidays.is_business_day(D(2026, 11, 23)))
        self.assertGreaterEqual(holidays.last_covered_year(), 2027)


class YukyuTest(unittest.TestCase):
    def test_full_time(self):
        g = yukyu.grants(D(2020, 4, 1), D(2027, 12, 31), days_per_week=5)
        self.assertEqual(g[0], (D(2020, 10, 1), 10))
        self.assertEqual([x[1] for x in g], [10, 11, 12, 14, 16, 18, 20, 20])

    def test_part_time_3_days(self):
        g = yukyu.grants(D(2026, 1, 1), D(2027, 12, 31), days_per_week=3)
        self.assertEqual([x[1] for x in g], [5, 6])

    def test_30_hours_is_full(self):
        g = yukyu.grants(D(2026, 1, 1), D(2026, 12, 31), days_per_week=4, hours_per_week=32)
        self.assertEqual(g[0][1], 10)

    def test_month_end_hire(self):
        self.assertEqual(yukyu.grants(D(2026, 8, 31), D(2027, 3, 1), days_per_week=5)[0][0], D(2027, 2, 28))

    def test_five_days(self):
        self.assertEqual(yukyu.five_day_check(D(2026, 4, 1), 10, 5, D(2026, 12, 1))[0], "達成")
        self.assertEqual(yukyu.five_day_check(D(2026, 4, 1), 10, 2, D(2026, 12, 1))[0], "あと3日")
        self.assertEqual(yukyu.five_day_check(D(2025, 4, 1), 10, 2, D(2026, 4, 1))[0], "未達（期限切れ）")
        self.assertEqual(yukyu.five_day_check(D(2026, 4, 1), 7, 0, D(2026, 12, 1))[0], "対象外")
        self.assertEqual(yukyu.five_day_check(D(2026, 4, 1), 10, 0, D(2026, 12, 1))[2], D(2027, 3, 31))


    def test_missing_days_with_short_hours_is_not_guessed(self):
        with self.assertRaises(yukyu.MissingDays):
            yukyu.grants(D(2026, 1, 1), D(2027, 12, 31), days_per_week=0, hours_per_week=20)

    def test_empty_days_and_hours_is_not_guessed(self):
        with self.assertRaises(yukyu.MissingDays):
            yukyu.grants(D(2026, 1, 1), D(2026, 7, 1), days_per_week=0, hours_per_week=0)


class SaburokuTest(unittest.TestCase):
    def months(self, *pairs):
        return [("%d月" % (i + 1), o * 60, h * 60) for i, (o, h) in enumerate(pairs)]

    def test_over_45_without_special(self):
        f = saburoku.check(self.months((46, 0)))
        self.assertEqual(f[0].level, "違反")

    def test_near_45(self):
        f = saburoku.check(self.months((40, 0)))
        self.assertEqual(f[0].level, "注意")

    def test_100_hours_including_holiday(self):
        f = saburoku.check(self.months((90, 10)), saburoku.Agreement(special=True))
        self.assertTrue(any("100時間以上" in x.message for x in f))

    def test_average_80(self):
        f = saburoku.check(self.months((85, 0), (80, 0)), saburoku.Agreement(special=True))
        self.assertTrue(any("2か月平均" in x.message for x in f))

    def test_seven_times(self):
        f = saburoku.check(self.months(*[(50, 0)] * 7), saburoku.Agreement(special=True))
        self.assertTrue(any("年6回を超えた" in x.message for x in f))

    def test_yearly(self):
        f = saburoku.check(self.months(*[(31, 0)] * 12))
        self.assertTrue(any("年の上限" in x.message for x in f))

    def test_yearly_reported_once(self):
        f = saburoku.check(self.months(*[(44, 0)] * 12))
        self.assertEqual(sum("年の上限" in x.message for x in f), 1)

    def test_special_monthly_limit(self):
        a = saburoku.Agreement(special=True, special_monthly_limit=75 * 60)
        f = saburoku.check(self.months((90, 0)), a)
        self.assertTrue(any(x.level == "違反" and "特別条項の月の上限" in x.message for x in f))

    def test_average_spans_previous_agreement_year(self):
        prior = [("前3月", 85 * 60, 0)]
        f = saburoku.check(self.months((80, 0)), saburoku.Agreement(special=True), prior=prior)
        self.assertTrue(any("2か月平均" in x.message for x in f))
        self.assertTrue(all(x.month == "1月" for x in f))


class CsvTest(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(parse_time("9:00"), 540)
        self.assertEqual(parse_time("２５：３０"), 1530)
        self.assertEqual(parse_time("9時30分"), 570)
        self.assertEqual(parse_time("0930"), 570)
        self.assertIsNone(parse_time(""))
        self.assertEqual(parse_minutes("1:00"), 60)
        self.assertEqual(parse_minutes("45"), 45)
        self.assertEqual(parse_minutes("1時間"), 60)
        self.assertEqual(parse_date("2026/12/1(火)"), D(2026, 12, 1))
        self.assertEqual(parse_date("2026年12月1日"), D(2026, 12, 1))
        self.assertEqual(parse_date("12/1", 2026), D(2026, 12, 1))
        with self.assertRaises(CsvError):
            parse_date("12/1")
        with self.assertRaises(CsvError):
            parse_time("9:75")

    def test_shift_from_csv_sjis(self):
        text = "社員番号,氏名,勤務日,出勤時刻,退勤時刻,休憩\r\n001,山田　太郎,2026/12/01,9:00,18:00,60\r\n002,佐藤 花子,2026/12/01,9:00,,60\r\n003,鈴木,おかしい,9:00,18:00,60\r\n"
        shifts, errors, _ = to_shifts(text.encode("cp932"))
        self.assertEqual(len(shifts), 2)
        self.assertEqual(shifts[0].person, "001")
        self.assertIsNone(shifts[1].end)
        self.assertEqual(errors[0][0], 4)

    def test_mapping(self):
        text = "名前,day,in,out\n山田,2026-12-01,9:00,18:00\n"
        with self.assertRaises(CsvError):
            to_shifts(text)
        shifts, _, _ = to_shifts(text, {"date": "day", "start": "in", "end": "out"})
        self.assertEqual(shifts[0].start, 540)
        with self.assertRaises(CsvError):
            to_shifts(text, {"date": "ない列"})

    def test_formula_guard(self):
        self.assertEqual(safe_cell("=1+1"), "'=1+1")
        self.assertEqual(safe_cell("＝SUM(A1)"), "'＝SUM(A1)")
        self.assertEqual(safe_cell("-5"), "-5")
        self.assertTrue(write_csv([["a"]]).startswith(b"\xef\xbb\xbf"))


if __name__ == "__main__":
    unittest.main()
