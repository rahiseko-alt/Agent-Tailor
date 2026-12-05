import { describe, expect, it } from "vitest";
import type { MallSetting, Product } from "@ec-inventory/shared";
import { mallStock, totalAllocated } from "./allocation.js";

const product: Product = { id: "p1", name: "商品A", sku: "A-1", stock: 48, basePrice: 1000, lowStockThreshold: 5 };

function mall(partial: Partial<MallSetting>): MallSetting {
  return {
    id: "m1",
    name: "テストモール",
    priceMarkupRate: 0,
    rounding: "floor1",
    allocationMode: "same",
    allocationRatio: 100,
    columns: [{ header: "在庫", field: "stock" }],
    ...partial,
  };
}

describe("mallStock", () => {
  it("same は実在庫と同数", () => {
    expect(mallStock(product, mall({ allocationMode: "same" }))).toBe(48);
  });
  it("ratio は割合で切り捨て", () => {
    expect(mallStock(product, mall({ allocationMode: "ratio", allocationRatio: 60 }))).toBe(28);
    expect(mallStock(product, mall({ allocationMode: "ratio", allocationRatio: 40 }))).toBe(19);
  });
  it("配分合計を計算できる", () => {
    const malls = [
      mall({ id: "a", allocationMode: "ratio", allocationRatio: 60 }),
      mall({ id: "b", allocationMode: "ratio", allocationRatio: 40 }),
    ];
    expect(totalAllocated(product, malls)).toBe(47);
  });
});
