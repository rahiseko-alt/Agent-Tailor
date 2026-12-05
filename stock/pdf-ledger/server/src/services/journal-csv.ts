import type { LedgerDocument, Settings } from '@pdf-ledger/shared';
import { csvCell } from '../lib/csv.js';

export interface JournalCsv {
  csv: string;
  includedCount: number;
  skippedCount: number;
}

// Builds the journal-entry CSV for a document. Lines that are still
// 要確認 are left out (and counted) instead of being exported with
// guessed values: a withdrawal becomes 相手科目 / 普通預金, a deposit
// becomes 普通預金 / 相手科目.
export function buildJournalCsv(doc: LedgerDocument, settings: Settings): JournalCsv {
  const rows: string[] = ['日付,借方科目,借方金額,貸方科目,貸方金額,摘要'];
  let includedCount = 0;
  let skippedCount = 0;
  for (const line of doc.lines) {
    if (line.needsCheck || !line.date || !line.account) {
      skippedCount += 1;
      continue;
    }
    if (line.withdrawal !== null && line.deposit === null) {
      rows.push([
        csvCell(line.date), csvCell(line.account), csvCell(line.withdrawal),
        csvCell(settings.bankAccountName), csvCell(line.withdrawal), csvCell(line.description),
      ].join(','));
      includedCount += 1;
    } else if (line.deposit !== null && line.withdrawal === null) {
      rows.push([
        csvCell(line.date), csvCell(settings.bankAccountName), csvCell(line.deposit),
        csvCell(line.account), csvCell(line.deposit), csvCell(line.description),
      ].join(','));
      includedCount += 1;
    } else {
      skippedCount += 1;
    }
  }
  return { csv: `\uFEFF${rows.join('\n')}\n`, includedCount, skippedCount };
}
