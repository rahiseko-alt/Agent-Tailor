import { describe, expect, it } from 'vitest';
import type { Expense } from '@expense-tailor/shared';
import { detectAllGaps, detectGaps } from './gaps.js';

function baseExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    amount: 1000, category: '通信費', createdAt: '2026-12-04T00:00:00.000Z',
    date: '2026-12-01', description: '携帯電話', hasReceipt: true, id: 'e1',
    matchedRule: '通信費: 携帯・回線・電話の語句', payee: '携帯会社',
    paymentMethod: 'bank', updatedAt: '2026-12-04T00:00:00.000Z', ...overrides,
  };
}

describe('detectGaps', () => {
  it('不足なしは空配列になる', () => {
    expect(detectGaps(baseExpense(), new Date('2026-12-04T00:00:00.000Z'))).toEqual([]);
  });
  it('領収書なしを検出する', () => {
    const gaps = detectGaps(baseExpense({ hasReceipt: false }), new Date('2026-12-04T00:00:00.000Z'));
    expect(gaps.map((g) => g.type)).toContain('NO_RECEIPT');
  });
  it('支払先なしを検出する', () => {
    const gaps = detectGaps(baseExpense({ payee: '' }), new Date('2026-12-04T00:00:00.000Z'));
    expect(gaps.map((g) => g.type)).toContain('NO_PAYEE');
  });
  it('金額0以下を検出する', () => {
    const gaps = detectGaps(baseExpense({ amount: 0 }), new Date('2026-12-04T00:00:00.000Z'));
    expect(gaps.map((g) => g.type)).toContain('AMOUNT_INVALID');
  });
  it('未来の日付を検出する', () => {
    const gaps = detectGaps(baseExpense({ date: '2027-01-01' }), new Date('2026-12-04T00:00:00.000Z'));
    expect(gaps.map((g) => g.type)).toContain('FUTURE_DATE');
  });
  it('未分類を検出する', () => {
    const gaps = detectGaps(baseExpense({ category: '未分類', matchedRule: null }), new Date('2026-12-04T00:00:00.000Z'));
    expect(gaps.map((g) => g.type)).toContain('UNCLASSIFIED');
  });
  it('OCRで取れなかった金額と日付を検出する', () => {
    const gaps = detectGaps(
      baseExpense({ ocrMissingFields: ['amount', 'date'], ocrText: 'サンプル商店 領収書' }),
      new Date('2026-12-04T00:00:00.000Z'),
    );
    expect(gaps.map((g) => g.type)).toContain('OCR_AMOUNT_MISSING');
    expect(gaps.map((g) => g.type)).toContain('OCR_DATE_MISSING');
  });
  it('5種すべて同時に検出できる', () => {
    const gaps = detectGaps(
      baseExpense({ amount: -100, category: '未分類', date: '2027-01-01', hasReceipt: false, matchedRule: null, payee: '' }),
      new Date('2026-12-04T00:00:00.000Z'),
    );
    expect(gaps).toHaveLength(5);
    expect(detectAllGaps([baseExpense()], new Date('2026-12-04T00:00:00.000Z'))).toEqual([]);
  });
});
