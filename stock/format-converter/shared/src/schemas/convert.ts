import { z } from 'zod';

export const convertRequestSchema = z.object({
  ruleId: z.string().min(1),
  csvText: z.string().min(1, '変換するCSVが空です'),
});
export type ConvertRequest = z.infer<typeof convertRequestSchema>;

// A row that could not be converted. rowNumber counts the header as row 1,
// so the first data row is row 2 — the same numbering a spreadsheet shows.
export interface ConvertIssue {
  rowNumber: number;
  reasons: string[];
}

export interface ConvertResult {
  headers: string[];
  rows: string[][];
  issues: ConvertIssue[];
  totalRows: number;
  convertedRows: number;
  issueRows: number;
  csv: string;
}
