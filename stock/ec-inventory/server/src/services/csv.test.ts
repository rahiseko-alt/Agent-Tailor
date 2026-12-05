import { describe, expect, it } from "vitest";
import type { MallSetting, Product } from "@ec-inventory/shared";
import { buildMallCsv, csvCell } from "./csv.js";

const mall: MallSetting = {
  id: "yahoo",
  name: "Yahoo!ショッピング",
  priceMarkupRate: 5,
  rounding: "floor1",
  allocationMode: "ratio",
  allocationRatio: 40,
  columns: [
    { header: "商品コード", field: "sku" },
    { header: "商品名", field: "name" },
    { header: "価格", field: "price" },
    { header: "在庫", field: "stock" },
  ],
};

const products: Product[] = [
  { id: "p1", name: "木製コースター", sku: "WC-1001", stock: 48, basePrice: 1200, lowStockThreshold: 10 },
  { id: "p2", name: "手作り石けん", sku: "SP-4001", stock: 60, basePrice: null, lowStockThreshold: 10 },
];

describe("buildMallCsv", () => {
  it("モールの列の形（列名と並び）でCSVを作る", () => {
    const csv = buildMallCsv(products, mall);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("商品コード,商品名,価格,在庫");
    // 価格は 1200 * 1.05 = 1260、在庫は 48 * 40% = 19（切り捨て）
    expect(lines[1]).toBe("WC-1001,木製コースター,1260,19");
  });
  it("価格未設定の商品は価格が空欄になる", () => {
    const csv = buildMallCsv(products, mall);
    const lines = csv.trim().split("\r\n");
    expect(lines[2]).toBe("SP-4001,手作り石けん,,24");
  });
});

describe("csvCell", () => {
  it("先頭が = + - @ のセルには ' を付ける", () => {
    expect(csvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(csvCell("+123")).toBe("'+123");
    expect(csvCell("-123")).toBe("'-123");
    expect(csvCell("@name")).toBe("'@name");
  });
  it("先頭の空白・タブを取り除いてから判定する", () => {
    expect(csvCell(" =SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(csvCell("\t@name")).toBe("'@name");
    expect(csvCell("  -123")).toBe("'-123");
    expect(csvCell("  WC-1001")).toBe("WC-1001");
  });
  it("カンマを含むセルは引用符で囲む", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
  });
  it("通常のセルはそのまま", () => {
    expect(csvCell("WC-1001")).toBe("WC-1001");
  });
});
