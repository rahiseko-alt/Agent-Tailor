frappe.listview_settings["Roumu Procedure"] = {
	add_fields: ["status", "due_date"],
	get_indicator(doc) {
		if (["完了", "取り下げ"].includes(doc.status)) return [doc.status, "gray", "status,=," + doc.status];
		if (doc.status === "提出済み") return ["提出済み", "blue", "status,=,提出済み"];
		if (!doc.due_date) return ["期限なし", "light-gray", "due_date,is,not set"];
		const left = frappe.datetime.get_day_diff(doc.due_date, frappe.datetime.get_today());
		if (left < 0) return ["期限切れ", "red", "due_date,<," + frappe.datetime.get_today()];
		if (left <= 7) return ["期限が近い", "orange", "due_date,<=," + frappe.datetime.add_days(frappe.datetime.get_today(), 7)];
		return [doc.status, "green", "status,=," + doc.status];
	},
};
