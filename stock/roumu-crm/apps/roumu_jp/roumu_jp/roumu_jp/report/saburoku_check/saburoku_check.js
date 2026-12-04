frappe.query_reports["Saburoku Check"] = {
	filters: [
		{ fieldname: "company", label: "顧問先", fieldtype: "Link", options: "Company", reqd: 1,
		  default: frappe.defaults.get_user_default("Company") },
		{ fieldname: "from_date", label: "協定の起算日（空なら顧問先の設定）", fieldtype: "Date" },
		{ fieldname: "only_issues", label: "違反と注意だけ", fieldtype: "Check" },
	],
	formatter(value, row, column, data, default_formatter) {
		value = default_formatter(value, row, column, data);
		if (column.fieldname === "level" && data) {
			const color = data.level === "違反" ? "red" : data.level === "注意" ? "orange" : "green";
			value = `<span class="indicator-pill ${color}">${value}</span>`;
		}
		return value;
	},
};
