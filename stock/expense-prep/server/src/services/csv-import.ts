import { createHash } from 'node:crypto';
import type { PaymentMethod } from '@expense-tailor/shared';

export interface CsvImportRow {
  amount: number;
  date: string;
  description: string;
  payee: string;
  paymentMethod: PaymentMethod;
}

export interface CsvImportParseResult {
  duplicateCount: number;
  rows: CsvImportRow[];
  skipped: { line: number; reason: string }[];
  warnings: string[];
}

/** 同一行の判定キー: 日付・金額・内容（摘要）が一致したら同じ明細とみなす。 */
export function expenseRowKey(row: { amount: number; date: string; description: string }): string {
  return createHash('sha256').update(`${row.date}|${row.amount}|${row.description}`).digest('hex');
}

const PAYMENT_METHOD_BY_LABEL: Record<string, PaymentMethod> = {
  cash: 'cash',
  bank: 'bank',
  owner: 'owner',
  unset: 'unset',
  '事業主借': 'owner',
  '普通預金': 'bank',
  '未設定': 'unset',
  '現金': 'cash',
  '銀行': 'bank',
};

export function parsePaymentMethodLabel(label: string | undefined): PaymentMethod | null {
  if (!label) return null;
  return PAYMENT_METHOD_BY_LABEL[label.trim()] ?? null;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) {
      cells.push(current.trim());
      current = '';
    } else current += char;
  }
  cells.push(current.trim());
  return cells.map((cell) => cell.replace(/^"|"$/g, '').replace(/""/g, '"'));
}

/**
 * 銀行明細CSVを解釈する。
 * 列は 日付,摘要,金額,支払先[,支払方法]。見出し行があれば「支払方法」列の位置を使う。
 * 支払方法が決められない行は一律「現金」にせず「未設定」にし、警告を出す。
 * 既存データと同一行（日付・金額・摘要のハッシュ一致）は二重登録せず数える。
 */
export function parseBankCsv(csvText: string, existingKeys: Set<string>): CsvImportParseResult {
  const lines = csvText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const rows: CsvImportRow[] = [];
  const skipped: { line: number; reason: string }[] = [];
  const warnings: string[] = [];
  const seenKeys = new Set(existingKeys);
  let duplicateCount = 0;
  let paymentColumnIndex = -1;
  let headerChecked = false;
  let warnedUnset = false;

  lines.forEach((line, index) => {
    const cells = parseCsvLine(line);
    if (!headerChecked) {
      headerChecked = true;
      if (cells[0] === '日付' || cells[2] === '金額') {
        paymentColumnIndex = cells.findIndex((cell) => cell === '支払方法' || cell === '支払い方法');
        return;
      }
    }
    if (cells.length < 4) { skipped.push({ line: index + 1, reason: '列が4つありません' }); return; }
    const amount = Number(cells[2]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cells[0]) || Number.isNaN(amount)) {
      skipped.push({ line: index + 1, reason: '日付または金額が正しくありません' });
      return;
    }
    const label = paymentColumnIndex >= 0 ? cells[paymentColumnIndex] : cells[4];
    const parsedMethod = parsePaymentMethodLabel(label);
    const paymentMethod: PaymentMethod = parsedMethod ?? 'unset';
    if (paymentMethod === 'unset' && !warnedUnset) {
      warnedUnset = true;
      warnings.push('支払方法が決められない行は「未設定」で登録しました。あとで直してください');
    }
    const row: CsvImportRow = {
      amount,
      date: cells[0],
      description: cells[1],
      payee: cells[3],
      paymentMethod,
    };
    const key = expenseRowKey(row);
    if (seenKeys.has(key)) {
      duplicateCount += 1;
      skipped.push({ line: index + 1, reason: '同じ明細が既に登録されています' });
      return;
    }
    seenKeys.add(key);
    rows.push(row);
  });

  return { duplicateCount, rows, skipped, warnings };
}
