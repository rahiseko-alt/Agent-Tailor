// 起動した労務管理CRM の画面を撮る（作る人向け。evidence/ の画像を作る）
// 使い方: ROUMU_URL=http://localhost:8080 ROUMU_PASSWORD=... node apps/roumu_jp/dev/screenshots.js evidence
const { chromium } = require("playwright");

const base = process.env.ROUMU_URL || "http://localhost:8080";
const out = process.argv[2] || "evidence";

async function shot(page, path, name, wait) {
	await page.goto(base + path, { waitUntil: "networkidle" });
	if (wait) await page.waitForSelector(wait, { timeout: 30000 });
	await page.waitForTimeout(2500);
	await page.screenshot({ path: `${out}/${name}.png`, fullPage: false });
	console.log("撮った:", name);
}

(async () => {
	const browser = await chromium.launch();
	const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: "ja-JP" });
	const r = await page.request.post(base + "/api/method/login", {
		data: { usr: "Administrator", pwd: process.env.ROUMU_PASSWORD },
	});
	if (!r.ok()) throw new Error("ログインできません: " + r.status());
	await shot(page, "/desk/roumu", "home", ".number-card, .widget");
	await shot(page, "/desk/roumu-procedure", "procedures", ".list-row");
	const imp = await page.evaluate(async () => {
		const r = await frappe.db.get_list("Roumu Kintai Import", { fields: ["name"], limit: 1 });
		return r[0] && r[0].name;
	});
	await shot(page, "/desk/roumu-kintai-import/" + imp, "kintai", ".form-grid");
	await page.evaluate(() => {
		const el = document.querySelector('[data-fieldname="summary"]');
		if (el) el.scrollIntoView({ block: "start" });
	});
	await page.waitForTimeout(1000);
	await page.screenshot({ path: `${out}/kintai.png` });
	const co = encodeURIComponent("架空商事株式会社");
	await shot(page, "/desk/query-report/Saburoku Check?company=" + co, "saburoku", ".dt-row");
	await shot(page, "/desk/query-report/Yukyu Check?company=" + co + "&as_of=2026-12-04", "yukyu", ".dt-row");
	await browser.close();
})();
