"""画面から呼ぶ小さな窓口。"""
import frappe

from roumu_jp.logic import deadlines


@frappe.whitelist()
def kind_rule(kind):
	k = deadlines.rule_of(kind)
	return {"event": k.event, "rule": k.rule}
