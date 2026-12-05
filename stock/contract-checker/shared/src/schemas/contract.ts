import { z } from 'zod';

export const TermKeySchema = z.enum([
  'amount',
  'paymentDue',
  'deliveryDue',
  'revisionScope',
  'rights',
  'nda',
  'cancellation',
]);
export type TermKey = z.infer<typeof TermKeySchema>;

export const TERM_KEYS: TermKey[] = [
  'amount',
  'paymentDue',
  'deliveryDue',
  'revisionScope',
  'rights',
  'nda',
  'cancellation',
];

export const TERM_LABELS: Record<TermKey, string> = {
  amount: '報酬額',
  paymentDue: '支払期日',
  deliveryDue: '納期',
  revisionScope: '修正の範囲',
  rights: '権利（著作権など）',
  nda: '秘密保持',
  cancellation: '解約条件',
};

export const ExtractedTermSchema = z.object({
  key: TermKeySchema,
  found: z.boolean(),
  /** 抜き出した内容の要約（見つからなければ null） */
  value: z.string().nullable(),
  /** 根拠になった元の文（見つからなければ null） */
  excerpt: z.string().nullable(),
  /** 数値で比べられる項目だけ入る指標（支払=日数、修正=回数） */
  metric: z.number().nullable(),
  /** 書かれてはいるが内容が確定していない（別途協議・別途定める等）場合は true。「要確認」として扱う */
  uncertain: z.boolean().optional().default(false),
});
export type ExtractedTerm = z.infer<typeof ExtractedTermSchema>;

export const MismatchSchema = z.object({
  key: TermKeySchema,
  contractValue: z.string(),
  standardValue: z.string(),
  note: z.string(),
});
export type Mismatch = z.infer<typeof MismatchSchema>;

export const QuestionDraftSchema = z.object({
  subject: z.string(),
  body: z.string(),
});
export type QuestionDraft = z.infer<typeof QuestionDraftSchema>;

export const CheckStatusSchema = z.enum(['checking', 'decided']);
export type CheckStatus = z.infer<typeof CheckStatusSchema>;

export const CheckRecordSchema = z.object({
  id: z.string(),
  title: z.string(),
  clientName: z.string(),
  sourceText: z.string(),
  terms: z.array(ExtractedTermSchema),
  missingKeys: z.array(TermKeySchema),
  mismatches: z.array(MismatchSchema),
  questions: z.object({
    email: QuestionDraftSchema,
    short: z.string(),
  }),
  status: CheckStatusSchema,
  decisionNote: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CheckRecord = z.infer<typeof CheckRecordSchema>;

export const AnalyzeCheckInputSchema = z.object({
  title: z.string().min(1),
  clientName: z.string().optional().default(''),
  sourceText: z.string().min(1),
});
export type AnalyzeCheckInput = z.infer<typeof AnalyzeCheckInputSchema>;

export const DecideInputSchema = z.object({
  note: z.string().optional().default(''),
});
export type DecideInput = z.infer<typeof DecideInputSchema>;
