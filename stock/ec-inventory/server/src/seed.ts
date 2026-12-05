import type { StoreData } from "@ec-inventory/shared";

// 見本データ。すべて架空の商品・数値で、実在の名前・金額・連絡先は入れていない。
export const seedData: StoreData = {
  products: [
    { id: "p1", name: "木製コースター 4枚セット", sku: "WC-1001", stock: 48, basePrice: 1200, lowStockThreshold: 10 },
    { id: "p2", name: "国産はちみつ 300g", sku: "HC-2001", stock: 25, basePrice: 1800, lowStockThreshold: 10 },
    { id: "p3", name: "リネンのエプロン", sku: "AP-3001", stock: 4, basePrice: 3500, lowStockThreshold: 5 },
    { id: "p4", name: "手作り石けん 3個セット", sku: "SP-4001", stock: 60, basePrice: null, lowStockThreshold: 10 },
    { id: "p5", name: "陶器のマグカップ", sku: "MG-5001", stock: 32, basePrice: 2400, lowStockThreshold: 8 },
    { id: "p6", name: "ドライフラワーのリース", sku: "DF-6001", stock: 12, basePrice: 4200, lowStockThreshold: 5 },
  ],
  malls: [
    {
      id: "rakuten",
      name: "楽天市場",
      priceMarkupRate: 10,
      rounding: "floor10",
      allocationMode: "ratio",
      allocationRatio: 60,
      columns: [
        { header: "商品名", field: "name" },
        { header: "SKU", field: "sku" },
        { header: "在庫数", field: "stock" },
        { header: "販売価格", field: "price" },
      ],
    },
    {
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
    },
  ],
  history: [
    {
      id: "h1",
      productId: "p1",
      sku: "WC-1001",
      name: "木製コースター 4枚セット",
      delta: 48,
      before: 0,
      after: 48,
      reason: "初回登録",
      at: "2026-12-01T09:00:00.000Z",
    },
    {
      id: "h2",
      productId: "p3",
      sku: "AP-3001",
      name: "リネンのエプロン",
      delta: -6,
      before: 10,
      after: 4,
      reason: "販売分を反映",
      at: "2026-12-02T15:30:00.000Z",
    },
  ],
};
