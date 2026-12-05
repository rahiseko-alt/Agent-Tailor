import { describe, it, expect } from 'vitest';
import { summarizeMonthly } from './monthly-summary.js';
import type { Quote } from '@quote-maker/shared';

function q(partial: Partial<Quote>): Quote {
  return {
    id: 'q', clientName: 'A', title: '見積', issueDate: '2026-12-05', status: 'SENT',
    lines: [{ description: '作業', quantity: 1, unitPrice: 10000, taxRate: 10 }],
    createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z',
    ...partial,
  };
}

describe('summarizeMonthly', () => {
  it('aggregates count, amounts and the acceptance rate for the month', () => {
    const s = summarizeMonthly([
      q({ id: '1', status: 'ACCEPTED' }),
      q({ id: '2', status: 'ACCEPTED' }),
      q({ id: '3', status: 'DECLINED' }),
      q({ id: '4', status: 'SENT' }),
      q({ id: '5', issueDate: '2026-11-05', status: 'ACCEPTED' }),
    ], '2026-12', '2026-12-10');
    expect(s.count).toBe(4);
    expect(s.totalAmount).toBe(44000);
    expect(s.acceptedCount).toBe(2);
    expect(s.acceptedAmount).toBe(22000);
    expect(s.decidedCount).toBe(3);
    expect(s.acceptanceRate).toBe(66.7);
  });
  it('returns a zero rate when nothing has been decided', () => {
    const s = summarizeMonthly([q({ id: '1', status: 'SENT' })], '2026-12', '2026-12-10');
    expect(s.acceptanceRate).toBe(0);
    expect(s.decidedCount).toBe(0);
  });
});
