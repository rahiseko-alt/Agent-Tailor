import { describe, expect, it } from 'vitest';
import type { LedgerDocument, ParsedLine, Settings } from '@pdf-ledger/shared';
import { buildJournalCsv } from './journal-csv.js';

const settings: Settings = {
  bankAccountName: '普通預金',
  accountRules: [],
  formats: [{
    name: '標準', dateMaxX: 120, withdrawalMinX: 305, withdrawalMaxX: 398,
    depositMinX: 398, depositMaxX: 486, balanceMinX: 486,
  }],
};

function line(partial: Partial<ParsedLine>): ParsedLine {
  return {
    id: 'line-1', rawText: '', date: '2026-11-02', description: '家賃 11月分',
    withdrawal: null, deposit: null, account: '地代家賃', matchedKeyword: '家賃',
    needsCheck: false, checkReasons: [], ...partial,
  };
}

function doc(lines: ParsedLine[]): LedgerDocument {
  return {
    id: 'doc-1', fileName: 'sample.pdf', uploadedAt: '2026-11-30T00:00:00.000Z',
    pageCount: 1, status: 'parsed', formatName: '標準', storedFile: 'doc-1.pdf', lines,
  };
}

describe('buildJournalCsv', () => {
  it('turns a withdrawal into 相手科目 / 普通預金 and a deposit into 普通預金 / 相手科目', () => {
    const { csv, includedCount, skippedCount } = buildJournalCsv(doc([
      line({ withdrawal: 88000 }),
      line({ id: 'line-2', date: '2026-11-08', description: '売上入金', withdrawal: null, deposit: 165000, account: '売上高', matchedKeyword: '売上' }),
    ]), settings);
    expect(includedCount).toBe(2);
    expect(skippedCount).toBe(0);
    expect(csv).toContain('"2026-11-02","地代家賃","88000","普通預金","88000","家賃 11月分"');
    expect(csv).toContain('"2026-11-08","普通預金","165000","売上高","165000","売上入金"');
  });

  it('leaves 要確認 lines out of the CSV and counts them', () => {
    const { csv, includedCount, skippedCount } = buildJournalCsv(doc([
      line({ withdrawal: 88000 }),
      line({ id: 'line-2', account: null, matchedKeyword: null, deposit: 30000, needsCheck: true, checkReasons: ['勘定科目が決められません'] }),
    ]), settings);
    expect(includedCount).toBe(1);
    expect(skippedCount).toBe(1);
    expect(csv.split('\n').filter((row) => row.length > 0)).toHaveLength(2); // header + 1 entry
  });

  it('guards formula-like descriptions against CSV injection', () => {
    const { csv } = buildJournalCsv(doc([
      line({ withdrawal: 100, description: '=1+1' }),
    ]), settings);
    expect(csv).toContain('"\'=1+1"');
  });
});
