import { loadStore } from "../store.js";

const data = loadStore();
console.log(`保存データを用意しました: 商品 ${data.products.length} 件 / モール設定 ${data.malls.length} 件`);
