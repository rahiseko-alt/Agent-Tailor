frappe.ui.form.on("Roumu Procedure", {
	kind(frm) {
		frm.trigger("refresh_hint");
	},
	refresh(frm) {
		frm.trigger("refresh_hint");
	},
	refresh_hint(frm) {
		if (!frm.doc.kind) return;
		frappe.call({
			method: "roumu_jp.api.kind_rule",
			args: { kind: frm.doc.kind },
			callback(r) {
				if (!r.message) return;
				frm.set_df_property("event_date", "description", "入れる日: " + r.message.event + "（期限: " + r.message.rule + "）");
			},
		});
	},
});
