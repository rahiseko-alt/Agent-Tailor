import { describe, expect, it } from "vitest";
import type { MallSetting, Product, StoreData } from "@ec-inventory/shared";
import { computeWarnings } from "./warnings.js";

function mall(id: string, ratio: number): MallSetting {
  return {
    id,
    name: id,
    priceMarkupRate: 0,
    rounding: "floor1",
    allocationMode: "ratio",
    allocationRatio: ratio,
    columns: [{ header: "在庫", field: "stock" }],
  };
}

function product(partial: Partial<Product>): Product {
  return { id: "p1", name: "商品A", sku: "A-1", stock: 50, basePrice: 1000, lowStockThreshold: 5, ...partial };
}

describe("computeWarnings", () => {
  it("在庫がしきい値以下なら low-stock", () => {
    const data: StoreData = { products: [product({ stock: 5 })], malls: [mall("a", 50)], history: [] };
    const warnings = computeWarnings(data);
    expect(warnings.map((w) => w.type)).toContain("low-stock");
  });
  it("価格が未設定なら price-unset", () => {
    const data: StoreData = { products: [product({ basePrice: null })], malls: [mall("a", 50)], history: [] };
    expect(computeWarnings(data).map((w) => w.type)).toContain("price-unset");
  });
  it("配分合計が実在庫を超えたら allocation-over", () => {
    const data: StoreData = {
      products: [product({ stock: 10 })],
      malls: [mall("a", 60), mall("b", 60)],
      history: [],
    };
    expect(computeWarnings(data).map((w) => w.type)).toContain("allocation-over");
  });
  it("問題が無ければ警告なし", () => {
    const data: StoreData = {
      products: [product({ stock: 50 })],
      malls: [mall("a", 60), mall("b", 40)],
      history: [],
    };
    expect(computeWarnings(data)).toHaveLength(0);
  });
});
