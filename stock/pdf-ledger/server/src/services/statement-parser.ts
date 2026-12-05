import { randomUUID } from 'node:crypto';
import type { ParsedLine, Settings, StatementFormat } from '@pdf-ledger/shared';
import type { PdfPageText, PositionedText } from './pdf-text.js';
import { suggestAccount } from './account-suggester.js';

const DATE_RE = /^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/;
const AMOUNT_RE = /^¥?[\d,]+$/;

interface RowCells {
  rawText: string;
  date: string | null;
  dateSeen: boolean;
  description: string;
  withdrawal: number | null;
  deposit: number | null;
  firstItemX: number;
  hasDateColumnItem: boolean;
}

function groupRows(items: PositionedText[]): PositionedText[][] {
  const sorted = [...items].sort((a, b) => (b.y - a.y) || (a.x - b.x));
  const rows: PositionedText[][] = [];
  for (const item of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last[0].y - item.y) <= 2.5) {
      last.push(item);
    } else {
      rows.push([item]);
    }
  }
  return rows.map((row) => [...row].sort((a, b) => a.x - b.x));
}

function parseAmount(text: string): number | null {
  if (!AMOUNT_RE.test(text)) return null;
  const value = Number(text.replace(/[¥,]/g, ''));
  return Number.isFinite(value) ? value : null;
}

function normalizeDate(text: string): string | null {
  const match = DATE_RE.exec(text);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

function splitRow(items: PositionedText[], format: StatementFormat): RowCells {
  let date: string | null = null;
  let dateSeen = false;
  const descriptionParts: string[] = [];
  let withdrawal: number | null = null;
  let deposit: number | null = null;
  let hasDateColumnItem = false;

  for (const item of items) {
    if (item.x < format.dateMaxX) {
      hasDateColumnItem = true;
      if (DATE_RE.test(item.str)) {
        dateSeen = true;
        date = normalizeDate(item.str);
      }
      continue;
    }
    if (item.x < format.withdrawalMinX) {
      descriptionParts.push(item.str);
      continue;
    }
    if (item.x >= format.balanceMinX) continue; // balance column: not a transaction amount
    const amount = parseAmount(item.str);
    if (amount === null) continue; // column headers and other labels
    if (item.x < format.withdrawalMaxX) {
      if (withdrawal === null) withdrawal = amount;
    } else if (item.x < format.depositMaxX) {
      if (deposit === null) deposit = amount;
    }
  }

  return {
    rawText: items.map((item) => item.str).join(' '),
    date,
    dateSeen,
    description: descriptionParts.join(' '),
    withdrawal,
    deposit,
    firstItemX: items[0]?.x ?? 0,
    hasDateColumnItem,
  };
}

// Works out the check reasons for a line and, when the account is still
// empty, tries the keyword rules. Anything that cannot be decided from the
// PDF text is never guessed: it stays empty and the reason is reported so
// the line is shown as 要確認.
export function evaluateLine(line: ParsedLine, settings: Settings): ParsedLine {
  const reasons: string[] = [];
  if (!line.date) reasons.push('日付が読めません');
  if (line.withdrawal === null && line.deposit === null) {
    reasons.push('金額が取れません');
  } else if (line.withdrawal !== null && line.deposit !== null) {
    reasons.push('出金と入金の両方に金額があります');
  }

  let { account, matchedKeyword } = line;
  if (!account) {
    const side = line.withdrawal !== null && line.deposit === null
      ? 'withdrawal'
      : line.deposit !== null && line.withdrawal === null
        ? 'deposit'
        : null;
    if (side) {
      const suggestion = suggestAccount(line.description, side, settings.accountRules);
      account = suggestion.account;
      matchedKeyword = suggestion.matchedKeyword;
    }
  }
  if (!account) reasons.push('勘定科目が決められません');

  return { ...line, account, matchedKeyword, checkReasons: reasons, needsCheck: reasons.length > 0 };
}

function parseWithFormat(pages: PdfPageText[], format: StatementFormat, settings: Settings): ParsedLine[] {
  const lines: ParsedLine[] = [];
  for (const page of pages) {
    for (const items of groupRows(page.items)) {
      if (items.length === 0) continue;
      const cells = splitRow(items, format);
      const isCandidate = cells.dateSeen || cells.withdrawal !== null || cells.deposit !== null;
      if (!isCandidate) {
        // A text-only row inside the description column is the continuation
        // of the previous transaction (long descriptions wrap in many
        // statements). Anything else is a header, footer or note: skip it.
        const previous = lines[lines.length - 1];
        if (previous && !cells.hasDateColumnItem && cells.description) {
          previous.description = `${previous.description} ${cells.description}`.trim();
          previous.rawText = `${previous.rawText} ${cells.rawText}`.trim();
        }
        continue;
      }
      if (!cells.dateSeen && cells.description.includes('合計')) continue; // totals row
      lines.push(evaluateLine({
        id: randomUUID(),
        rawText: cells.rawText,
        date: cells.date,
        description: cells.description,
        withdrawal: cells.withdrawal,
        deposit: cells.deposit,
        account: null,
        matchedKeyword: null,
        needsCheck: false,
        checkReasons: [],
      }, settings));
    }
  }
  // Continuation rows may have completed a description after its account was
  // proposed, so re-evaluate every line once at the end.
  return lines.map((line) => (line.account ? line : evaluateLine({ ...line, account: null, matchedKeyword: null }, settings)));
}

export interface ParseResult {
  lines: ParsedLine[];
  formatName: string | null;
}

// Tries every registered layout and keeps the one that reads the most
// dated transaction rows, so adding a layout for a new bank is enough to
// support it.
export function parseStatement(pages: PdfPageText[], settings: Settings): ParseResult {
  let best: ParseResult = { lines: [], formatName: null };
  let bestScore = -1;
  for (const format of settings.formats) {
    const lines = parseWithFormat(pages, format, settings);
    const score = lines.filter((line) => line.date !== null).length;
    if (score > bestScore) {
      bestScore = score;
      best = { lines, formatName: format.name };
    }
  }
  return best;
}
