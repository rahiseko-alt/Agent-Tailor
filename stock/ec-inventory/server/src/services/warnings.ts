import type { StoreData, StockWarning } from "@ec-inventory/shared";
import { totalAllocated } from "./allocation.js";

// 「要確認」の警告を計算する。判定できない・危ない状態は落とさず警告として出す。
// - low-stock: 在庫が商品ごとのしきい値以下
// - price-unset: 基本価格が未設定
// - allocation-over: 全モールへの在庫配分の合計が実在庫を超える（売り越しの恐れ）
export function computeWarnings(data: StoreData): StockWarning[] {
  const warnings: StockWarning[] = [];
  for (const product of data.products) {
    if (product.stock <= product.lowStockThreshold) {
      warnings.push({
        type: "low-stock",
        productId: product.id,
        sku: product.sku,
        name: product.name,
        message: `在庫が残りわずかです（在庫 ${product.stock} / しきい値 ${product.lowStockThreshold}）`,
      });
    }
    if (product.basePrice === null) {
      warnings.push({
        type: "price-unset",
        productId: product.id,
        sku: product.sku,
        name: product.name,
        message: "基本価格が未設定です。モール向けCSVでは価格が空欄になります",
      });
    }
    const allocated = totalAllocated(product, data.malls);
    if (allocated > product.stock) {
      warnings.push({
        type: "allocation-over",
        productId: product.id,
        sku: product.sku,
        name: product.name,
        message: `モールへの在庫配分の合計（${allocated}）が実在庫（${product.stock}）を超えています。売り越しにご注意ください`,
      });
    }
  }
  return warnings;
}
