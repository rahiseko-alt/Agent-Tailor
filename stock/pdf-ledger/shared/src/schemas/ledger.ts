import { z } from 'zod';

// A keyword rule that proposes the counter account for a statement line.
// Rules are tried in order; the first rule whose keyword appears in the
// description and whose side matches the line wins.
export const accountRuleSchema = z.object({
  keyword: z.string().min(1),
  account: z.string().min(1),
  side: z.enum(['withdrawal', 'deposit', 'both']),
});
export type AccountRule = z.infer<typeof accountRuleSchema>;

// One statement layout. Columns are located by the x coordinate (in PDF
// points) where a text run starts on the page, so a new bank or layout is
// supported by adding one more entry here instead of changing the parser.
export const statementFormatSchema = z.object({
  name: z.string().min(1),
  dateMaxX: z.number().positive(),
  withdrawalMinX: z.number().nonnegative(),
  withdrawalMaxX: z.number().positive(),
  depositMinX: z.number().nonnegative(),
  depositMaxX: z.number().positive(),
  balanceMinX: z.number().positive(),
});
export type StatementFormat = z.infer<typeof statementFormatSchema>;

// Everything a customer is expected to adjust lives in this one settings
// object: the ledger name of the bank account itself, the account keyword
// rules, and the statement layouts.
export const settingsSchema = z.object({
  bankAccountName: z.string().min(1),
  accountRules: z.array(accountRuleSchema),
  formats: z.array(statementFormatSchema).min(1),
});
export type Settings = z.infer<typeof settingsSchema>;

export const parsedLineSchema = z.object({
  id: z.string(),
  rawText: z.string(),
  date: z.string().nullable(),
  description: z.string(),
  withdrawal: z.number().nullable(),
  deposit: z.number().nullable(),
  account: z.string().nullable(),
  matchedKeyword: z.string().nullable(),
  needsCheck: z.boolean(),
  checkReasons: z.array(z.string()),
});
export type ParsedLine = z.infer<typeof parsedLineSchema>;

export const ledgerDocumentSchema = z.object({
  id: z.string(),
  fileName: z.string(),
  uploadedAt: z.string(),
  pageCount: z.number(),
  status: z.enum(['parsed', 'no-text']),
  formatName: z.string().nullable(),
  storedFile: z.string(),
  lines: z.array(parsedLineSchema),
});
export type LedgerDocument = z.infer<typeof ledgerDocumentSchema>;

export const documentSummarySchema = z.object({
  id: z.string(),
  fileName: z.string(),
  uploadedAt: z.string(),
  pageCount: z.number(),
  status: z.enum(['parsed', 'no-text']),
  formatName: z.string().nullable(),
  lineCount: z.number(),
  needsCheckCount: z.number(),
});
export type DocumentSummary = z.infer<typeof documentSummarySchema>;

// A manual fix for one line. Fields that are absent stay as they are;
// a field set to null clears the value (and usually keeps the line in
// the 要確認 state until the missing piece is filled in).
export const lineUpdateSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  description: z.string().min(1).optional(),
  withdrawal: z.number().nonnegative().nullable().optional(),
  deposit: z.number().nonnegative().nullable().optional(),
  account: z.string().min(1).nullable().optional(),
});
export type LineUpdate = z.infer<typeof lineUpdateSchema>;
