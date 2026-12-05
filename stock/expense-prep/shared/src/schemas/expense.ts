import { z } from 'zod';

export const ExpenseCategorySchema = z.enum([
  '旅費交通費',
  '通信費',
  '消耗品費',
  '会議費',
  '広告宣伝費',
  '外注工賃',
  '水道光熱費',
  '地代家賃',
  '租税公課',
  '雑費',
  '未分類',
]);
export type ExpenseCategory = z.infer<typeof ExpenseCategorySchema>;

export const PaymentMethodSchema = z.enum(['cash', 'bank', 'owner', 'unset']);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const PaymentMethodLabels: Record<PaymentMethod, string> = {
  bank: '普通預金',
  cash: '現金',
  owner: '事業主借',
  unset: '未設定',
};

export const ExpenseSchema = z.object({
  // OCRで読み取れなかった項目は 0 や当日で埋めず、未入力（null）のまま「要確認」にする。
  amount: z.number().int().nullable(),
  category: ExpenseCategorySchema,
  createdAt: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  description: z.string().min(1),
  hasReceipt: z.boolean(),
  id: z.string().min(1),
  matchedRule: z.string().nullable(),
  ocrMissingFields: z.array(z.string()).optional(),
  ocrText: z.string().nullable().optional(),
  payee: z.string(),
  paymentMethod: PaymentMethodSchema,
  // 領収書の原本画像（server/data/uploads/ 以下の相対パス）。手入力の登録では null。
  receiptImage: z.string().nullable().optional(),
  updatedAt: z.string(),
});
export type Expense = z.infer<typeof ExpenseSchema>;

export const CreateExpenseSchema = z.object({
  amount: z.number().int(),
  category: ExpenseCategorySchema.optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().min(1).max(500),
  hasReceipt: z.boolean().optional().default(false),
  payee: z.string().max(200).optional().default(''),
  paymentMethod: PaymentMethodSchema.optional().default('cash'),
});
export type CreateExpenseInput = z.infer<typeof CreateExpenseSchema>;

export const UpdateExpenseSchema = CreateExpenseSchema.partial();
export type UpdateExpenseInput = z.infer<typeof UpdateExpenseSchema>;

export const CsvImportSchema = z.object({
  csvText: z.string().min(1).max(200000),
});
export type CsvImportInput = z.infer<typeof CsvImportSchema>;

export const GapTypeSchema = z.enum([
  'AMOUNT_INVALID',
  'FUTURE_DATE',
  'NO_PAYEE',
  'NO_RECEIPT',
  'OCR_AMOUNT_MISSING',
  'OCR_DATE_MISSING',
  'UNCLASSIFIED',
]);
export type GapType = z.infer<typeof GapTypeSchema>;

export const GapSchema = z.object({
  expenseId: z.string(),
  message: z.string(),
  type: GapTypeSchema,
});
export type Gap = z.infer<typeof GapSchema>;

export const JournalEntrySchema = z.object({
  creditAccount: z.string(),
  creditAmount: z.number().int(),
  date: z.string(),
  debitAccount: z.string(),
  debitAmount: z.number().int(),
  description: z.string(),
  expenseId: z.string(),
  payee: z.string(),
});
export type JournalEntry = z.infer<typeof JournalEntrySchema>;

export const MonthlySummarySchema = z.object({
  byCategory: z.array(z.object({ category: ExpenseCategorySchema, total: z.number().int() })),
  byPaymentMethod: z.array(
    z.object({ paymentMethod: PaymentMethodSchema, total: z.number().int() }),
  ),
  count: z.number().int(),
  month: z.string(),
  noReceiptCount: z.number().int(),
  topCategories: z.array(z.object({ category: ExpenseCategorySchema, total: z.number().int() })),
  total: z.number().int(),
  unclassifiedCount: z.number().int(),
});
export type MonthlySummary = z.infer<typeof MonthlySummarySchema>;
