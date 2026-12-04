frappe.query_reports["Yukyu Check"] = {
	filters: [
		{ fieldname: "company", label: "顧問先", fieldtype: "Link", options: "Company", reqd: 1,
		  default: frappe.defaults.get_user_default("Company") },
		{ fieldname: "as_of", label: "基準日", fieldtype: "Date", default: frappe.datetime.get_today() },
	],
	onload(report) {
		report.page.add_inner_button("付与を休暇の割り当てに入れる", () => {
			const f = report.get_values();
			frappe.confirm(
				"「休暇の割り当て」が「まだ」の人に、直近の付与日数で割り当てを作ります。よろしいですか？",
				() => {
					frappe.call({
						method: "roumu_jp.roumu_jp.report.yukyu_check.yukyu_check.create_allocations",
						args: { company: f.company, as_of: f.as_of },
						freeze: true,
						callback(r) {
							const m = r.message || { made: [], failed: [] };
							let html = m.made.length + " 人に割り当てを作りました。";
							if (m.failed.length) {
								html += "<br><br>作れなかった人（" + m.failed.length + " 人）:<br>" +
									m.failed.map((x) => frappe.utils.escape_html(x)).join("<br>");
							}
							frappe.msgprint({ message: html, indicator: m.failed.length ? "orange" : "green" });
							report.refresh();
						},
					});
				}
			);
		});
	},
	formatter(value, row, column, data, default_formatter) {
		value = default_formatter(value, row, column, data);
		if (column.fieldname === "status" && data && data.status) {
			const s = data.status;
			const color = s.startsWith("未達") || s.startsWith("要確認") ? "red" : s.startsWith("あと") ? "orange" : s === "達成" ? "green" : "gray";
			value = `<span class="indicator-pill ${color}">${value}</span>`;
		}
		if (column.fieldname === "previous" && data && data.previous) {
			value = `<span class="indicator-pill red">${value}</span>`;
		}
		return value;
	},
};
