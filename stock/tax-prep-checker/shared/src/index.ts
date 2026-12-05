import { z } from "zod";

export * from "./logic.js";

// 申告区分
export const filingTypeSchema = z.enum(["blue", "white"]);
export type FilingType = z.infer<typeof filingTypeSchema>;

// 書類の5分類
export const categorySchema = z.enum([
  "income",
  "expense",
  "deductions",
  "identity",
  "prior",
]);
export type Category = z.infer<typeof categorySchema>;

export const categoryLabels: Record<Category, string> = {
  income: "収入",
  expense: "経費",
  deductions: "所得控除",
  identity: "本人確認",
  prior: "前年の控え・届出",
};

// チェックリスト項目の状態
export const itemStatusSchema = z.enum(["done", "missing", "not_needed"]);
export type ItemStatus = z.infer<typeof itemStatusSchema>;

export const checklistItemSchema = z.object({
  id: z.string().min(1),
  category: categorySchema,
  name: z.string().min(1),
  status: itemStatusSchema,
  note: z.string().default(""),
});
export type ChecklistItem = z.infer<typeof checklistItemSchema>;

// 控除証明書の種類
export const deductionKindSchema = z.enum([
  "pension",
  "health_insurance",
  "life_insurance",
  "earthquake_insurance",
  "mutual_aid",
  "hometown_tax",
  "medical",
]);
export type DeductionKind = z.infer<typeof deductionKindSchema>;

export const deductionKindLabels: Record<DeductionKind, string> = {
  pension: "国民年金",
  health_insurance: "国民健康保険",
  life_insurance: "生命保険",
  earthquake_insurance: "地震保険",
  mutual_aid: "小規模企業共済",
  hometown_tax: "ふるさと納税",
  medical: "医療費",
};

// 控除証明書の状態
export const certificateStatusSchema = z.enum([
  "received",
  "reissue_needed",
  "not_applicable",
]);
export type CertificateStatus = z.infer<typeof certificateStatusSchema>;

export const certificateSchema = z.object({
  id: z.string().min(1),
  kind: deductionKindSchema,
  issuer: z.string().min(1),
  status: certificateStatusSchema,
  amount: z.number().int().nonnegative(),
  note: z.string().default(""),
});
export type Certificate = z.infer<typeof certificateSchema>;

// 売上・源泉徴収の記録
export const salesRecordSchema = z.object({
  id: z.string().min(1),
  client: z.string().min(1),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  invoiceAmount: z.number().int().nonnegative(),
  paidAmount: z.number().int().nonnegative(),
  withholding: z.number().int().nonnegative(),
  hasPaymentStatement: z.boolean(),
});
export type SalesRecord = z.infer<typeof salesRecordSchema>;

// 設定（顧客に合わせて変える所はここ1か所に集約する）
export const settingsSchema = z.object({
  businessName: z.string().min(1),
  filingType: filingTypeSchema,
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  enabledDeductions: z.array(deductionKindSchema),
  useAccountant: z.boolean(),
});
export type Settings = z.infer<typeof settingsSchema>;

export const storeSchema = z.object({
  settings: settingsSchema,
  checklist: z.array(checklistItemSchema),
  certificates: z.array(certificateSchema),
  salesRecords: z.array(salesRecordSchema),
});
export type Store = z.infer<typeof storeSchema>;

// API入力
export const updateItemStatusSchema = z.object({
  status: itemStatusSchema,
});

export const certificateInputSchema = certificateSchema.omit({ id: true });
export const updateCertificateSchema = certificateInputSchema.partial();

export const salesRecordInputSchema = salesRecordSchema.omit({ id: true });
export const updateSalesRecordSchema = salesRecordInputSchema.partial();

export const updateSettingsSchema = settingsSchema.partial();
