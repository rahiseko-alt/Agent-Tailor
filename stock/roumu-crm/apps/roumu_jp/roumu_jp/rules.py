"""顧問先（会社）の設定から、計算の決まりを作る。"""
import frappe

from roumu_jp.logic.kintai import Rules
from roumu_jp.logic.saburoku import Agreement

WEEKDAY_INDEX = {"月曜": 0, "火曜": 1, "水曜": 2, "木曜": 3, "金曜": 4, "土曜": 5, "日曜": 6}


def kintai_rules(company):
	c = frappe.get_cached_doc("Company", company)
	hours = c.get("roumu_prescribed_hours") or 8
	legal = c.get("roumu_legal_holiday") or "日曜"
	closing = c.get("roumu_closing_day") or "末日"
	return Rules(
		prescribed_minutes=int(round(float(hours) * 60)),
		weekly_limit_minutes=2640 if (c.get("roumu_weekly_limit") or "").startswith("44") else 2400,
		legal_holiday_weekday=WEEKDAY_INDEX.get(legal),
		week_start_weekday=WEEKDAY_INDEX.get(c.get("roumu_week_start") or "日曜", 6),
		closing_day=0 if closing == "末日" else int(closing),
	)


def describe(company, rules):
	inv = {v: k for k, v in WEEKDAY_INDEX.items()}
	return "所定労働時間 %d:%02d／週の法定労働時間 %d時間／法定休日 %s／週の始まり %s／締め日 %s" % (
		rules.prescribed_minutes // 60, rules.prescribed_minutes % 60, rules.weekly_limit_minutes // 60,
		inv.get(rules.legal_holiday_weekday, "決めていない"), inv[rules.week_start_weekday],
		"末日" if rules.closing_day == 0 else "%d日" % rules.closing_day)


def agreement(company):
	c = frappe.get_cached_doc("Company", company)
	return Agreement(
		monthly_limit=int(c.get("roumu_36_monthly") or 45) * 60,
		yearly_limit=int(c.get("roumu_36_yearly") or 360) * 60,
		special=bool(c.get("roumu_36_special")),
		special_yearly_limit=int(c.get("roumu_36_special_yearly") or 720) * 60,
		special_times=int(c.get("roumu_36_special_times") or 6),
		special_monthly_limit=int(c.get("roumu_36_special_monthly") or 0) * 60,
	)
