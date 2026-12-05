import type { CsvField, MallSetting, Product } from "@ec-inventory/shared";
import { mallStock } from "./allocation.js";
import { mallPrice } from "./pricing.js";

// CSVインジェクション対策: 先頭の空白・タブを取り除いてから判定し、
// = + - @ で始まるセルは ' を付ける（先頭に空白を置く手口も防ぐ）。
export function csvCell(value: string): string {
  let v = value.replace(/^[ \t]+/, "");
  if (/^[=+\-@]/.test(v)) {
    v = `'${v}`;
  }
  if (/[",\r\n]/.test(v)) {
    v = `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

function fieldValue(product: Product, mall: MallSetting, field: CsvField): string {
  switch (field) {
    case "sku":
      return product.sku;
    case "name":
      return product.name;
    case "stock":
      return String(mallStock(product, mall));
    case "price": {
      const price = mallPrice(product.basePrice, mall);
      return price === null ? "" : String(price);
    }
  }
}

// モールの列定義に沿って、換算済みの在庫・価格で更新用CSVを作る。
export function buildMallCsv(products: Product[], mall: MallSetting): string {
  const lines: string[] = [];
  lines.push(mall.columns.map((c) => csvCell(c.header)).join(","));
  for (const product of products) {
    lines.push(mall.columns.map((c) => csvCell(fieldValue(product, mall, c.field))).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}
