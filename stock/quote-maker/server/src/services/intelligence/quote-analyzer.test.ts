import { describe, it, expect } from 'vitest';
import { analyzeQuote } from './quote-analyzer.js';
import type { Quote } from '@quote-maker/shared';

const base: Quote = {
  id: 'q1', clientName: '株式会社あおぞら商店', clientContact: 'keiri@example.com',
  title: '見積', issueDate: '2026-12-01', validUntil: '2026-12-15', sentAt: '2026-12-01',
  status: 'SENT',
  lines: [{ description: '作業', quantity: 1, unitPrice: 10000, taxRate: 10 }],
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
};

describe('analyzeQuote', () => {
  it('keeps SENT while the validity period remains', () => {
    const a = analyzeQuote(base, '2026-12-10');
    expect(a.status).toBe('SENT');
    expect(a.daysLeft).toBe(5);
    expect(a.total).toBe(11000);
  });
  it('derives EXPIRED for a SENT quote past validUntil', () => {
    const a = analyzeQuote(base, '2026-12-16');
    expect(a.status).toBe('EXPIRED');
    expect(a.daysLeft).toBe(-1);
  });
  it('derives EXPIRED for a DRAFT quote past validUntil', () => {
    const a = analyzeQuote({ ...base, status: 'DRAFT', sentAt: null }, '2026-12-20');
    expect(a.status).toBe('EXPIRED');
  });
  it('never expires ACCEPTED or DECLINED quotes', () => {
    expect(analyzeQuote({ ...base, status: 'ACCEPTED' }, '2027-01-01').status).toBe('ACCEPTED');
    expect(analyzeQuote({ ...base, status: 'DECLINED' }, '2027-01-01').status).toBe('DECLINED');
  });
  it('is still valid on the last day and has no daysLeft without validUntil', () => {
    expect(analyzeQuote(base, '2026-12-15').status).toBe('SENT');
    const a = analyzeQuote({ ...base, validUntil: undefined }, '2026-12-10');
    expect(a.daysLeft).toBeNull();
    expect(a.status).toBe('SENT');
  });
});
