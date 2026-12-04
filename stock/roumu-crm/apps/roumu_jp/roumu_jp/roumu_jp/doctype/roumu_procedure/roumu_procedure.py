"""手続き: 種類と発生日から提出期限を出す。"""
import frappe
from frappe.model.document import Document
from frappe.utils import getdate, today

from roumu_jp.logic import deadlines, holidays

DONE = ("完了", "取り下げ")


class RoumuProcedure(Document):
	def validate(self):
		kind = deadlines.rule_of(self.kind)
		self.deadline_rule = kind.rule
		self.event_hint = kind.event
		if not self.manual_due:
			ev = getdate(self.event_date) if self.event_date else None
			if self.kind == "その他":
				if not self.due_date:
					frappe.throw("「その他」の手続きは、提出期限を手で入れてください（「期限を手で決める」に印）。")
			else:
				self.due_date = deadlines.deadline(self.kind, ev)
		if self.status == "提出済み" and not self.submitted_on:
			self.submitted_on = today()
		self.days_left = label(self)
		if self.due_date and getdate(self.due_date).year > holidays.last_covered_year() and not self.manual_due:
			frappe.msgprint("%d年の祝日の一覧が入っていないため、期限は土日だけで動かしています。祝日に当たらないか確かめてください。"
							% getdate(self.due_date).year, indicator="orange", alert=True)


def label(doc):
	done = doc.status in DONE or doc.status == "提出済み"
	return deadlines.status_of(getdate(doc.due_date) if doc.due_date else None, getdate(today()), done)
