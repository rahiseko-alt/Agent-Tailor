import { createApp } from "./app.js";
import { getToken } from "./security.js";
import { loadStore } from "./store.js";

const port = Number(process.env.PORT ?? 4012);

loadStore(); // 初回は seed から保存データを作る
const app = createApp();
app.listen(port, "127.0.0.1", () => {
  const token = getToken();
  console.log(`EC在庫・価格の一元管理を起動しました: http://127.0.0.1:${port}/`);
  // トークンはURLに含めず、この1行だけに表示する（履歴やログに残さないため）。
  console.log(`ログイン用トークン: ${token}`);
});
