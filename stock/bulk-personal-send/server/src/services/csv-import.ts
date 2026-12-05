import { randomUUID } from 'node:crypto';
import type { Recipient } from '@bulk-personal-send/shared';
import {
  DESTINATION_HEADERS, FILE_LIST_HEADERS, FILENAME_HEADERS, NAME_HEADERS,
} from '../config.js';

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

export interface SkippedRow { row: number; reason: string }
export interface RecipientImportResult { recipients: Recipient[]; skipped: SkippedRow[] }
export interface FileImportResult { files: string[]; skipped: SkippedRow[] }

function normalizeHeader(cell: string): string {
  return cell.normalize('NFKC').replace(/\s/g, '').trim();
}

// 宛先一覧CSVを読む。先頭から5行以内に見出し行（名前の列を含む行）を探し、
// 列名で対応付ける。名前・送り先・ファイル名以外の列は、見出しをキーとした
// 差し込み項目（fields）として取り込む。送り先やファイル名が空の行も、
// 検査で「要確認」として出すために取り込む。名前が空の行だけは理由付きで除く。
export function parseRecipientsCsv(text: string): RecipientImportResult {
  const rows = parseCsv(text);
  const recipients: Recipient[] = [];
  const skipped: SkippedRow[] = [];

  let headerIndex = -1;
  let nameCol = 0;
  let destCol = 1;
  let fileCol = 2;
  let extraCols: { col: number; key: string }[] = [];

  const limit = Math.min(rows.length, 5);
  for (let i = 0; i < limit; i += 1) {
    const cells = rows[i].map(normalizeHeader);
    const n = cells.findIndex((c) => NAME_HEADERS.includes(c));
    if (n >= 0) {
      headerIndex = i;
      nameCol = n;
      const d = cells.findIndex((c) => DESTINATION_HEADERS.includes(c));
      const f = cells.findIndex((c) => FILENAME_HEADERS.includes(c));
      destCol = d >= 0 ? d : -1;
      fileCol = f >= 0 ? f : -1;
      extraCols = cells
        .map((c, col) => ({ col, key: rows[i][col].trim() }))
        .filter(({ col }) => col !== nameCol && col !== destCol && col !== fileCol);
      break;
    }
  }

  const start = headerIndex >= 0 ? headerIndex + 1 : 0;
  for (let i = start; i < rows.length; i += 1) {
    const r = rows[i];
    const name = (r[nameCol] ?? '').trim();
    if (!name) { skipped.push({ row: i + 1, reason: '名前が空です' }); continue; }
    const fields: Record<string, string> = {};
    for (const { col, key } of extraCols) {
      if (key) fields[key] = (r[col] ?? '').trim();
    }
    recipients.push({
      id: randomUUID(),
      name,
      destination: destCol >= 0 ? (r[destCol] ?? '').trim() : '',
      fileName: fileCol >= 0 ? (r[fileCol] ?? '').trim() : '',
      fields,
      confirmed: false,
    });
  }
  return { recipients, skipped };
}

// ファイル一覧CSVを読む。1列のCSVで、見出し行があれば読み飛ばす。
// 空行は理由付きで除き、重複は1つにまとめる。
export function parseFilesCsv(text: string): FileImportResult {
  const rows = parseCsv(text);
  const files: string[] = [];
  const skipped: SkippedRow[] = [];
  rows.forEach((r, i) => {
    const name = (r[0] ?? '').trim();
    if (i === 0 && FILE_LIST_HEADERS.includes(normalizeHeader(name))) return;
    if (!name) { skipped.push({ row: i + 1, reason: 'ファイル名が空です' }); return; }
    if (!files.includes(name)) files.push(name);
  });
  return { files, skipped };
}
