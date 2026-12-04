import { describe, expect, it } from 'vitest';
import type { Expense } from '@expense-tailor/shared';
import { computeMonthlySummary } from './monthly-summary.js';

function expense(overrides: Partial<Expense>): Expense {
  return {
    amount: 1000, category: '通信費', createdAt: '2026-12-04T00:00:00.000Z',
    date: '2026-12-01', description: '携帯電話', hasReceipt: true, id: 'e1',
    matchedRule: null, payee: '携帯会社', paymentMethod: 'bank',
    updatedAt: '2026-12-04T00:00:00.000Z', ...overrides,
  };
}

describe('computeMonthlySummary', () => {
  it('科目別・支払方法別の合計を出す', () => {
    const summary = computeMonthlySummary([
      expense({ amount: 10000, category: '通信費', id: 'a', paymentMethod: 'bank' }),
      expense({ amount: 5000, category: '通信費', id: 'b', paymentMethod: 'cash' }),
      expense({ amount: 3000, category: '旅費交通費', id: 'c', paymentMethod: 'cash' }),
    ], '2026-12');
    expect(summary.total).toBe(18000);
    expect(summary.count).toBe(3);
    expect(summary.byCategory[0]).toEqual({ category: '通信費', total: 15000 });
    expect(summary.topCategories).toHaveLength(2);
  });
  it('対象月以外は含めない', () => {
    const summary = computeMonthlySummary([
      expense({ amount: 10000, date: '2026-11-30', id: 'a' }),
      expense({ amount: 5000, date: '2026-12-01', id: 'b' }),
    ], '2026-12');
    expect(summary.total).toBe(5000);
    expect(summary.count).toBe(1);
  });
  it('領収書なしと未分類の件数を数える', () => {
    const summary = computeMonthlySummary([
      expense({ category: '未分類', hasReceipt: false, id: 'a' }),
      expense({ hasReceipt: true, id: 'b' }),
    ], '2026-12');
    expect(summary.noReceiptCount).toBe(1);
    expect(summary.unclassifiedCount).toBe(1);
  });
  it('端数は切り捨てる', () => {
    const summary = computeMonthlySummary([expense({ amount: 1999, id: 'a' })], '2026-12');
    expect(summary.total).toBe(1999);
    expect(computeMonthlySummary([], '2026-12').total).toBe(0);
  });
});
