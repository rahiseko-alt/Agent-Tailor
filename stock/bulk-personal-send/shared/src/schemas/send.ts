import { z } from 'zod';

// 宛先1件分。名前・送り先・割り当てるファイル名を持ち、それ以外の列
// （金額・対象月など）は差し込み項目として fields に入る。
// 送り先やファイル名が空でも登録はできる（検査で「要確認」として出すため）。
export const RecipientSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(200),
  destination: z.string().max(300),
  fileName: z.string().max(300),
  fields: z.record(z.string().max(100), z.string().max(1000)),
  confirmed: z.boolean(),
});
export type Recipient = z.infer<typeof RecipientSchema>;

export const CreateRecipientSchema = RecipientSchema.omit({ id: true, confirmed: true }).extend({
  destination: z.string().max(300).default(''),
  fileName: z.string().max(300).default(''),
  fields: z.record(z.string().max(100), z.string().max(1000)).default({}),
});
export type CreateRecipientInput = z.infer<typeof CreateRecipientSchema>;

export const UpdateRecipientSchema = CreateRecipientSchema.partial();
export type UpdateRecipientInput = z.infer<typeof UpdateRecipientSchema>;

// 文面のひな形。{{名前}} {{送り先}} {{ファイル名}} は宛先の値が入り、
// それ以外の {{キー}} は宛先の差し込み項目（fields）の値が入る。
export const TemplateSchema = z.object({
  subject: z.string().max(500),
  body: z.string().max(10000),
});
export type Template = z.infer<typeof TemplateSchema>;

export const SetFilesSchema = z.object({
  files: z.array(z.string().min(1).max(300)).max(1000),
});
export type SetFilesInput = z.infer<typeof SetFilesSchema>;

export const ConfirmSchema = z.object({
  confirmed: z.boolean(),
});
export type ConfirmInput = z.infer<typeof ConfirmSchema>;

// データの初期化（見本データへの復元）は、明示的な確認フラグが必須。
// フラグが無いリクエストは 400 で断る。
export const ResetSchema = z.object({
  confirm: z.literal(true),
});
export type ResetInput = z.infer<typeof ResetSchema>;

export const ImportCsvSchema = z.object({
  csv: z.string().min(1).max(2_000_000),
});
export type ImportCsvInput = z.infer<typeof ImportCsvSchema>;

// 検査結果。ready は「要確認」の理由が1つも無いこと。issues は理由の文言。
export interface PlanRow {
  recipientId: string;
  name: string;
  destination: string;
  fileName: string;
  subject: string;
  body: string;
  issues: string[];
  ready: boolean;
  confirmed: boolean;
}

export interface PlanResult {
  rows: PlanRow[];
  summary: {
    total: number;
    readyCount: number;
    reviewCount: number;
    confirmedCount: number;
    // 宛先が1件以上あり、要確認が無く、全員が確認済みのときだけ true。
    preparationComplete: boolean;
  };
  // ひな形で使われている差し込み項目のキー一覧（組み込み＋追加項目）。
  placeholders: string[];
}

// ひな形から差し込み項目のキーを取り出す。{{ キー }} の空白は許す。
export function extractPlaceholders(text: string): string[] {
  const keys: string[] = [];
  const pattern = /\{\{\s*([^{}]+?)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    const key = m[1].trim();
    if (key && !keys.includes(key)) keys.push(key);
  }
  return keys;
}
