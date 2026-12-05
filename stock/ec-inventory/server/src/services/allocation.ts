import type { MallSetting, Product } from "@ec-inventory/shared";

// そのモールへ出す在庫数。same は実在庫と同数、ratio は割合で切り捨て。
export function mallStock(product: Product, mall: MallSetting): number {
  if (mall.allocationMode === "same") return product.stock;
  return Math.floor((product.stock * mall.allocationRatio) / 100);
}

// 全モールへの配分合計（実在庫との比較に使う）。
export function totalAllocated(product: Product, malls: MallSetting[]): number {
  return malls.reduce((sum, mall) => sum + mallStock(product, mall), 0);
}
