import { randomUUID } from 'node:crypto';
import type { BankEntry, Receivable } from '@payment-matching/shared';

// 最小限のCSVパーサ。引用符・引用符内のカンマと改行・CRLF・BOM に対応する。
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 1; } else { inQuotes = false; }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// 「88,000」「88,000円」「８８０００」のような金額表記を読む。読めなければ null。
export function parseAmount(raw: string): number | null {
  const t = raw.normalize('NFKC').replace(/,/g, '').replace(/\s/g, '').replace(/円/g, '').replace(/[¥￥]/g, '');
  if (!/^-?\d+$/.test(t)) return null;
  return Number.parseInt(t, 10);
}

// 「2026/12/3」「2026-12-03」「2026年12月3日」「20261203」を YYYY-MM-DD にする。
export function parseDate(raw: string): string | null {
  const t = raw.normalize('NFKC').trim();
  const m = t.match(/^(\d{4})[/\-年](\d{1,2})[/\-月](\d{1,2})日?$/)
    ?? t.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

interface ColumnMap { [key: string]: number }

function findHeader(rows: string[][], nameHeaders: string[], amountHeaders: string[]): { index: number; map: ColumnMap } | null {
  const limit = Math.min(rows.length, 5);
  for (let i = 0; i < limit; i += 1) {
    const map: ColumnMap = {};
    rows[i].forEach((cell, col) => {
      const c = cell.normalize('NFKC').replace(/\s/g, '');
      if (nameHeaders.includes(c)) map.name = col;
      if (amountHeaders.includes(c)) map.amount = col;
    });
    if (map.name !== undefined && map.amount !== undefined) return { index: i, map };
  }
  return null;
}

function pickColumn(rows: string[][], headerIndex: number, candidates: string[]): number | undefined {
  let found: number | undefined;
  rows[headerIndex].forEach((cell, col) => {
    const c = cell.normalize('NFKC').replace(/\s/g, '');
    if (candidates.includes(c)) found = col;
  });
  return found;
}

import {
  BANK_AMOUNT_HEADERS, BANK_DATE_HEADERS, BANK_NAME_HEADERS, CLIENT_HEADERS,
  DUE_HEADERS, INVOICE_NO_HEADERS, MAX_CSV_ROWS, NOTE_HEADERS, RECEIVABLE_AMOUNT_HEADERS,
} from '../config.js';

// データ行数が上限を超えたCSVは、黙って一部だけ読むようなことはせず、
// 明確なエラーにする。
export class CsvRowLimitError extends Error {
  constructor() {
    super(`CSVの行数が上限（${MAX_CSV_ROWS}行）を超えています。ファイルを分けて読み込んでください`);
    this.name = 'CsvRowLimitError';
  }
}

function assertRowLimit(totalRows: number, start: number): void {
  if (totalRows - start > MAX_CSV_ROWS) throw new CsvRowLimitError();
}

export interface SkippedRow { row: number; reason: string }
export interface BankImportResult { entries: BankEntry[]; skipped: SkippedRow[] }
export interface ReceivableImportResult { receivables: Receivable[]; skipped: SkippedRow[] }

// 銀行の入金明細CSVを読む。見出し行があれば列名で対応付け、無ければ
// 左から「日付・名前・金額」の順とみなす。読めない行は黙って捨てず、
// 行番号と理由を skipped に返す。
export function parseBankCsv(text: string): BankImportResult {
  const rows = parseCsv(text);
  const header = findHeader(rows, BANK_NAME_HEADERS, BANK_AMOUNT_HEADERS);
  const entries: BankEntry[] = [];
  const skipped: SkippedRow[] = [];
  let dateCol = 0; let nameCol = 1; let amountCol = 2; let start = 0;
  if (header) {
    start = header.index + 1;
    nameCol = header.map.name;
    amountCol = header.map.amount;
    dateCol = pickColumn(rows, header.index, BANK_DATE_HEADERS) ?? 0;
  }
  assertRowLimit(rows.length, start);
  for (let i = start; i < rows.length; i += 1) {
    const r = rows[i];
    const date = parseDate(r[dateCol] ?? '');
    const name = (r[nameCol] ?? '').trim();
    const amount = parseAmount(r[amountCol] ?? '');
    if (!date) { skipped.push({ row: i + 1, reason: '日付を読めませんでした' }); continue; }
    if (!name) { skipped.push({ row: i + 1, reason: '名前が空です' }); continue; }
    if (amount === null) { skipped.push({ row: i + 1, reason: '金額を読めませんでした' }); continue; }
    if (amount <= 0) { skipped.push({ row: i + 1, reason: '入金ではない行（金額が0以下）です' }); continue; }
    entries.push({ id: randomUUID(), date, name, amount });
  }
  return { entries, skipped };
}

// 売掛一覧CSVを読む。見出し行があれば列名で対応付け、無ければ
// 左から「取引先名・請求金額・期限・請求番号」の順とみなす。
export function parseReceivablesCsv(text: string): ReceivableImportResult {
  const rows = parseCsv(text);
  const header = findHeader(rows, CLIENT_HEADERS, RECEIVABLE_AMOUNT_HEADERS);
  const receivables: Receivable[] = [];
  const skipped: SkippedRow[] = [];
  let clientCol = 0; let amountCol = 1; let dueCol = 2; let noCol: number | undefined = 3; let noteCol: number | undefined;
  let start = 0;
  if (header) {
    start = header.index + 1;
    clientCol = header.map.name;
    amountCol = header.map.amount;
    dueCol = pickColumn(rows, header.index, DUE_HEADERS) ?? -1;
    noCol = pickColumn(rows, header.index, INVOICE_NO_HEADERS);
    noteCol = pickColumn(rows, header.index, NOTE_HEADERS);
  }
  assertRowLimit(rows.length, start);
  for (let i = start; i < rows.length; i += 1) {
    const r = rows[i];
    const clientName = (r[clientCol] ?? '').trim();
    const amount = parseAmount(r[amountCol] ?? '');
    const dueDate = dueCol >= 0 ? parseDate(r[dueCol] ?? '') : null;
    if (!clientName) { skipped.push({ row: i + 1, reason: '取引先名が空です' }); continue; }
    if (amount === null || amount <= 0) { skipped.push({ row: i + 1, reason: '請求金額を読めませんでした' }); continue; }
    if (!dueDate) { skipped.push({ row: i + 1, reason: '期限を読めませんでした' }); continue; }
    const invoiceNumber = noCol !== undefined ? (r[noCol] ?? '').trim() : '';
    const note = noteCol !== undefined ? (r[noteCol] ?? '').trim() : '';
    receivables.push({
      id: randomUUID(), clientName, amount, dueDate,
      ...(invoiceNumber ? { invoiceNumber } : {}),
      ...(note ? { note } : {}),
    });
  }
  return { receivables, skipped };
}
