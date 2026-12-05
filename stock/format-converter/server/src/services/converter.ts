import type { ConvertIssue, ConvertResult, Rule } from '@format-converter/shared';
import { buildCsv } from '../lib/csv.js';
import { parseCsv } from './csv-parse.js';
import { applyTransforms, TransformError } from './transforms.js';

// A problem with the conversion as a whole (not a single row): the API turns
// this into a 400 with the message, which describes what the user must fix.
export class ConvertError extends Error {}

const isEmptyRow = (row: string[]): boolean => row.every((cell) => cell.trim() === '');

export function convert(rule: Rule, csvText: string): ConvertResult {
  const parsed = parseCsv(csvText).filter((row) => row.length > 0);
  if (parsed.length === 0) throw new ConvertError('CSVにヘッダー行がありません');

  const headers = parsed[0].map((h) => h.trim());
  const dataRows = parsed.slice(1).filter((row) => !isEmptyRow(row));

  // Resolve each output column to an input column index (or a fixed value).
  // A required column whose source is missing stops the whole conversion:
  // converting without it would silently produce wrong output.
  const missing: string[] = [];
  const resolved = rule.columns.map((col) => {
    if (col.fixedValue !== null) return { col, index: -1 };
    const index = col.sourceColumns
      .map((name) => headers.indexOf(name.trim()))
      .find((i) => i >= 0);
    if (index === undefined) {
      if (col.required) missing.push(col.targetName);
      return { col, index: -1 };
    }
    return { col, index };
  });
  if (missing.length > 0) {
    throw new ConvertError(`入力ファイルに必須列の元になる列がありません: ${missing.join('、')}`);
  }

  const outHeaders = rule.columns.map((col) => col.targetName);
  const outRows: string[][] = [];
  const issues: ConvertIssue[] = [];

  dataRows.forEach((row, i) => {
    const rowNumber = i + 2; // header is row 1
    const reasons: string[] = [];
    const out: string[] = [];
    for (const { col, index } of resolved) {
      if (col.fixedValue !== null) { out.push(col.fixedValue); continue; }
      let value = index >= 0 ? (row[index] ?? '') : '';
      if (value.trim() === '' && col.defaultValue !== '') value = col.defaultValue;
      if (value.trim() !== '') {
        try {
          value = applyTransforms(value, col.transforms);
        } catch (err) {
          if (err instanceof TransformError) {
            reasons.push(`列「${col.targetName}」: ${err.message}`);
            out.push('');
            continue;
          }
          throw err;
        }
      }
      if (col.required && value.trim() === '') {
        reasons.push(`必須列「${col.targetName}」が空です`);
      }
      out.push(value);
    }
    if (reasons.length > 0) issues.push({ rowNumber, reasons });
    else outRows.push(out);
  });

  return {
    headers: outHeaders,
    rows: outRows,
    issues,
    totalRows: dataRows.length,
    convertedRows: outRows.length,
    issueRows: issues.length,
    csv: buildCsv(outHeaders, outRows),
  };
}
