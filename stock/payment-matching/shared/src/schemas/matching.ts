import { z } from 'zod';

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// 銀行の入金明細1行分。CSVから読み込んだ、日付・入金名義・金額だけを持つ。
export const BankEntrySchema = z.object({
  id: z.string(),
  date: dateString,
  name: z.string().min(1).max(200),
  amount: z.number().int().positive(),
});
export type BankEntry = z.infer<typeof BankEntrySchema>;

// 売掛1件分。請求先・請求金額・支払期限を持つ。
export const ReceivableSchema = z.object({
  id: z.string(),
  clientName: z.string().min(1).max(200),
  amount: z.number().int().positive(),
  dueDate: dateString,
  invoiceNumber: z.string().max(100).optional(),
  note: z.string().max(500).optional(),
});
export type Receivable = z.infer<typeof ReceivableSchema>;

// 名寄せ対応表の1行分。銀行側の名前（入金名義）と取引先名の対応を覚える。
export const NameMappingSchema = z.object({
  id: z.string(),
  bankName: z.string().min(1).max(200),
  clientName: z.string().min(1).max(200),
});
export type NameMapping = z.infer<typeof NameMappingSchema>;

export const CreateNameMappingSchema = NameMappingSchema.omit({ id: true });
export type CreateNameMappingInput = z.infer<typeof CreateNameMappingSchema>;

export const ImportCsvSchema = z.object({
  csv: z.string().min(1).max(2_000_000),
});
export type ImportCsvInput = z.infer<typeof ImportCsvSchema>;

// 消込の判定結果。matched は自動で消込済みにでき、unpaid は入金がまだ無く、
// review は人が確かめる必要があるもの（自動では確定しない）。
export type MatchStatus = 'matched' | 'unpaid' | 'review';

export interface ReceivableMatch {
  receivableId: string;
  status: MatchStatus;
  bankEntryIds: string[];
  // review のときに、なぜ自動で確定できないかを言葉で出す。
  reason?: string;
  // 金額が合わないときの差額（入金合計 − 請求金額）。
  difference?: number;
  // 名寄せ対応表で結び付いた場合は true。
  viaMapping?: boolean;
}

export interface BankEntryMatch {
  bankEntryId: string;
  status: 'used' | 'unused' | 'review';
  receivableId?: string;
  reason?: string;
}

export interface MatchSummary {
  receivableCount: number;
  matchedCount: number;
  unpaidCount: number;
  reviewCount: number;
  matchedAmount: number;
  unpaidAmount: number;
  reviewAmount: number;
  bankEntryCount: number;
  usedEntryCount: number;
  unusedEntryCount: number;
}

export interface MatchRunResult {
  receivables: ReceivableMatch[];
  bankEntries: BankEntryMatch[];
  summary: MatchSummary;
}

// 名前の表記ゆれを吸収する正規化の規則。画面にもこのまま表示する。
export interface NormalizationRule {
  id: string;
  label: string;
  description: string;
  example: string;
}

export const NORMALIZATION_RULES: NormalizationRule[] = [
  {
    id: 'width',
    label: '全角・半角をそろえる',
    description: '半角カタカナや全角英数字を、全角カタカナ・半角英数字に統一します。',
    example: 'ｱｵｿﾞﾗｼｮｳﾃﾝ → アオゾラショウテン',
  },
  {
    id: 'kana',
    label: 'ひらがなをカタカナにする',
    description: 'ひらがなはカタカナに変換してから比べます。',
    example: 'さくらじゅく → サクラジュク',
  },
  {
    id: 'legal-form',
    label: '法人格を取り除く',
    description: '株式会社・有限会社・合同会社・（株）などの法人格は、名前の前後にあっても取り除きます。カタカナ表記（カブシキガイシャ等）も対象です。',
    example: '株式会社アオゾラショウテン → アオゾラショウテン',
  },
  {
    id: 'spaces',
    label: '空白を取り除く',
    description: '全角・半角のスペースはすべて取り除きます。',
    example: 'ミナト コウボウ → ミナトコウボウ',
  },
  {
    id: 'long-vowel',
    label: '長音（ー）のゆれを吸収する',
    description: '長音符「ー」は取り除いて比べます。',
    example: 'サーバー保守 → サーバ保守 と サーバー保守 を同じとみなす',
  },
  {
    id: 'symbols',
    label: '記号を取り除く',
    description: '中点（・）や括弧などの記号は取り除きます。',
    example: 'ミナト・コウボウ → ミナトコウボウ',
  },
];
