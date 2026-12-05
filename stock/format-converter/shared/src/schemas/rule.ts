import { z } from 'zod';

// One value-level clean-up applied to a cell while converting. The editor in
// the dashboard offers these in a fixed order (trim, width, then amount or
// date), but the stored rule keeps them as an ordered list.
export const dateOutputFormatSchema = z.enum(['YYYY-MM-DD', 'YYYY/MM/DD', 'YYYYMMDD', 'YYYY年M月D日']);
export type DateOutputFormat = z.infer<typeof dateOutputFormatSchema>;

export const transformSchema = z.object({
  type: z.enum(['trim', 'hankaku', 'zenkaku', 'date', 'amount']),
  // Only used by the date transform: the output format for the date.
  dateFormat: dateOutputFormatSchema.optional(),
});
export type Transform = z.infer<typeof transformSchema>;

// One output column of a conversion rule.
// - fixedValue が null でないときは、その固定値をそのまま出す（入力列は見ない）。
// - sourceColumns は入力列名の候補（別名）。入力ファイルに実在する最初の候補を使う。
// - defaultValue は、変換前の値が空だったときに使う既定値（空文字なら使わない）。
export const columnRuleSchema = z.object({
  targetName: z.string().min(1, '出力列名が必要です'),
  sourceColumns: z.array(z.string()).default([]),
  fixedValue: z.string().nullable().default(null),
  transforms: z.array(transformSchema).default([]),
  required: z.boolean().default(false),
  defaultValue: z.string().default(''),
});
export type ColumnRule = z.infer<typeof columnRuleSchema>;

const columnsCheck = (columns: ColumnRule[], ctx: z.RefinementCtx): void => {
  const seen = new Set<string>();
  columns.forEach((col, i) => {
    if (seen.has(col.targetName)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, 'targetName'], message: `出力列名が重複しています: ${col.targetName}` });
    }
    seen.add(col.targetName);
    if (col.fixedValue === null && col.sourceColumns.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, 'sourceColumns'], message: `列「${col.targetName}」には入力列か固定値が必要です` });
    }
  });
};

export const ruleSchema = z.object({
  id: z.string(),
  name: z.string().min(1, 'ルール名が必要です'),
  description: z.string().default(''),
  columns: z.array(columnRuleSchema).min(1, '出力列が1つ以上必要です').superRefine(columnsCheck),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Rule = z.infer<typeof ruleSchema>;

export const ruleInputSchema = z.object({
  name: z.string().min(1, 'ルール名が必要です'),
  description: z.string().default(''),
  columns: z.array(columnRuleSchema).min(1, '出力列が1つ以上必要です').superRefine(columnsCheck),
});
export type RuleInput = z.infer<typeof ruleInputSchema>;

// A sample input file bundled with the product (all fictional data).
export const sampleSchema = z.object({
  id: z.string(),
  name: z.string(),
  csvText: z.string(),
});
export type Sample = z.infer<typeof sampleSchema>;

export const storeSchema = z.object({
  rules: z.array(ruleSchema).default([]),
  samples: z.array(sampleSchema).default([]),
});
export type StoreData = z.infer<typeof storeSchema>;
