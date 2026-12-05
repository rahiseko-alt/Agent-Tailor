import { z } from "zod";

// 端数処理の方式。none は1円単位に四捨五入、それ以外は指定単位で切り捨て・切り上げ。
export const roundingModeSchema = z.enum(["none", "floor1", "floor10", "floor100", "ceil10"]);
export type RoundingMode = z.infer<typeof roundingModeSchema>;

// 在庫の配分方式。same は実在庫と同数をそのまま出す、ratio は割合で配分する。
export const allocationModeSchema = z.enum(["same", "ratio"]);
export type AllocationMode = z.infer<typeof allocationModeSchema>;

// CSVの1列分。field は台帳のどの値を出すか、header はモール側の列名。
export const csvFieldSchema = z.enum(["sku", "name", "stock", "price"]);
export type CsvField = z.infer<typeof csvFieldSchema>;

export const csvColumnSchema = z.object({
  header: z.string().min(1),
  field: csvFieldSchema,
});
export type CsvColumn = z.infer<typeof csvColumnSchema>;

// モールごとの設定。変える所はこの形に集約し、保存先は store の malls だけ。
export const mallSettingSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  // 基本価格への上乗せ率（パーセント。10 なら +10%）
  priceMarkupRate: z.number().min(-90).max(1000),
  rounding: roundingModeSchema,
  allocationMode: allocationModeSchema,
  // ratio のときの配分率（パーセント）
  allocationRatio: z.number().min(0).max(100),
  columns: z.array(csvColumnSchema).min(1),
});
export type MallSetting = z.infer<typeof mallSettingSchema>;

export const productSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  sku: z.string().min(1),
  stock: z.number().int().min(0),
  // null は価格未設定（警告の対象）
  basePrice: z.number().int().min(0).nullable(),
  lowStockThreshold: z.number().int().min(0),
});
export type Product = z.infer<typeof productSchema>;

export const stockHistoryEntrySchema = z.object({
  id: z.string().min(1),
  productId: z.string().min(1),
  sku: z.string(),
  name: z.string(),
  delta: z.number().int(),
  before: z.number().int(),
  after: z.number().int(),
  reason: z.string(),
  at: z.string().min(1),
});
export type StockHistoryEntry = z.infer<typeof stockHistoryEntrySchema>;

export const storeDataSchema = z.object({
  products: z.array(productSchema),
  malls: z.array(mallSettingSchema),
  history: z.array(stockHistoryEntrySchema),
});
export type StoreData = z.infer<typeof storeDataSchema>;

// 警告（要確認）の種類
export const warningTypeSchema = z.enum(["low-stock", "price-unset", "allocation-over"]);
export type WarningType = z.infer<typeof warningTypeSchema>;

export interface StockWarning {
  type: WarningType;
  productId: string;
  sku: string;
  name: string;
  message: string;
}
