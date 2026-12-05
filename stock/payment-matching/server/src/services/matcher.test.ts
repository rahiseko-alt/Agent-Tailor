import { describe, expect, it } from 'vitest';
import type { BankEntry, NameMapping, Receivable } from '@payment-matching/shared';
import { runMatching } from './matcher.js';

let seq = 0;
const entry = (name: string, amount: number, date = '2026-12-01'): BankEntry => ({
  id: `e${(seq += 1)}`, date, name, amount,
});
const receivable = (clientName: string, amount: number, dueDate = '2026-12-10'): Receivable => ({
  id: `r${(seq += 1)}`, clientName, amount, dueDate,
});
const mapping = (bankName: string, clientName: string): NameMapping => ({
  id: `m${(seq += 1)}`, bankName, clientName,
});

describe('runMatching', () => {
  it('matches an exact payment despite name spelling differences', () => {
    const r = receivable('株式会社アオゾラショウテン', 88000);
    const e = entry('ｱｵｿﾞﾗｼｮｳﾃﾝ', 88000);
    const result = runMatching([e], [r], []);
    expect(result.receivables[0]).toMatchObject({ status: 'matched', bankEntryIds: [e.id] });
    expect(result.bankEntries[0]).toMatchObject({ status: 'used', receivableId: r.id });
    expect(result.summary).toMatchObject({ matchedCount: 1, matchedAmount: 88000 });
  });

  it('matches split payments whose total equals the billed amount', () => {
    const r = receivable('合同会社みなとこうぼう', 110000);
    const e1 = entry('ミナトコウボウ', 60000);
    const e2 = entry('ミナト コウボウ', 50000);
    const result = runMatching([e1, e2], [r], []);
    expect(result.receivables[0].status).toBe('matched');
    expect(new Set(result.receivables[0].bankEntryIds)).toEqual(new Set([e1.id, e2.id]));
    expect(result.summary.usedEntryCount).toBe(2);
  });

  it('sends an amount mismatch to review with the difference', () => {
    const r = receivable('有限会社タンポポウンソウ', 54000);
    const e = entry('タンポポウンソウ', 50000);
    const result = runMatching([e], [r], []);
    expect(result.receivables[0]).toMatchObject({ status: 'review', difference: -4000 });
    expect(result.receivables[0].reason).toContain('一致しません');
  });

  it('marks a receivable with no payment as unpaid', () => {
    const r = receivable('株式会社ひまわり食品', 72000);
    const result = runMatching([], [r], []);
    expect(result.receivables[0].status).toBe('unpaid');
    expect(result.summary.unpaidAmount).toBe(72000);
  });

  it('sends a payment from an unknown payer to review', () => {
    const r = receivable('株式会社アオゾラショウテン', 88000);
    const e = entry('ナゾノフリコミ', 9999);
    const result = runMatching([e], [r], []);
    const entryResult = result.bankEntries.find((b) => b.bankEntryId === e.id);
    expect(entryResult?.status).toBe('review');
    expect(entryResult?.reason).toContain('見つかりませんでした');
    expect(result.receivables[0].status).toBe('unpaid');
  });

  it('does not auto-decide when one payment could belong to two equal bills', () => {
    const r1 = receivable('かもめいんさつ', 20000, '2026-12-05');
    const r2 = receivable('かもめいんさつ', 20000, '2026-12-20');
    const e = entry('カモメインサツ', 20000);
    const result = runMatching([e], [r1, r2], []);
    expect(result.receivables.map((x) => x.status)).toEqual(['review', 'review']);
    expect(result.bankEntries[0].status).toBe('review');
  });

  it('matches equal bills when there are enough equal payments', () => {
    const r1 = receivable('かもめいんさつ', 20000, '2026-12-05');
    const r2 = receivable('かもめいんさつ', 20000, '2026-12-20');
    const e1 = entry('カモメインサツ', 20000, '2026-12-04');
    const e2 = entry('カモメインサツ', 20000, '2026-12-19');
    const result = runMatching([e1, e2], [r1, r2], []);
    expect(result.receivables.map((x) => x.status)).toEqual(['matched', 'matched']);
  });

  it('uses the name mapping table when the reading differs', () => {
    const r = receivable('山田電気設備', 45000);
    const e = entry('ヤマダデンキセツビ', 45000);
    const without = runMatching([e], [r], []);
    expect(without.bankEntries[0].status).toBe('review');
    const withMap = runMatching([e], [r], [mapping('ヤマダデンキセツビ', '山田電気設備')]);
    expect(withMap.receivables[0]).toMatchObject({ status: 'matched', viaMapping: true });
  });

  it('sends an extra payment to review after all bills are matched', () => {
    const r = receivable('さくらじゅく', 33000);
    const e1 = entry('サクラジュク', 33000);
    const e2 = entry('サクラジュク', 5000);
    const result = runMatching([e1, e2], [r], []);
    expect(result.receivables[0].status).toBe('matched');
    const extra = result.bankEntries.find((b) => b.bankEntryId === e2.id);
    expect(extra?.status).toBe('review');
    expect(extra?.reason).toContain('余っています');
  });
});

describe('runMatching time budget', () => {
  it('sends split-payment candidates to review (時間切れ) when the budget is exhausted', () => {
    const r = receivable('合同会社みなとこうぼう', 110000);
    const e1 = entry('ミナトコウボウ', 60000);
    const e2 = entry('ミナト コウボウ', 50000);
    const result = runMatching([e1, e2], [r], [], { timeBudgetMs: 0 });
    expect(result.receivables[0].status).toBe('review');
    expect(result.receivables[0].reason).toContain('時間切れ');
  });

  it('still matches split payments with a generous budget', () => {
    const r = receivable('合同会社みなとこうぼう', 110000);
    const e1 = entry('ミナトコウボウ', 60000);
    const e2 = entry('ミナト コウボウ', 50000);
    const result = runMatching([e1, e2], [r], [], { timeBudgetMs: 60_000 });
    expect(result.receivables[0].status).toBe('matched');
  });
});
