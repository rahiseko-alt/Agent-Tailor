frappe.ui.form.on("Roumu Kintai Import", {
	refresh(frm) {
		if (frm.is_new() || !frm.doc.csv_file) return;
		frm.add_custom_button("集計する", () => {
			frappe.call({
				doc: frm.doc,
				method: "tally",
				freeze: true,
				freeze_message: "集計しています…",
				callback(r) {
					frm.reload_doc();
					if (r.message) {
						frappe.msgprint(
							r.message.people + " 人を集計しました。要確認は " + r.message.findings + " 件です。",
							"集計しました"
						);
					}
				},
			});
		}).addClass("btn-primary");
		["detail_file", "monthly_file"].forEach((f) => {
			if (frm.doc[f]) {
				frm.add_custom_button(frm.fields_dict[f].df.label + "を開く", () => window.open(frm.doc[f]), "書き出し");
			}
		});
	},
});
