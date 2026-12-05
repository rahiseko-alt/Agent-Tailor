import { describe, it, expect } from 'vitest';
import { analyzeInvoice } from './invoice-analyzer.js';
import type { Invoice } from '@invoice-tailor/shared';

const base: Invoice = {
  id: 'x', clientName: 'A', issuerName: 'B', issueDate: '2026-01-01', dueDate: '2026-01-31',
  sentAt: '2026-01-02', lines: [{ description: 'a', quantity: 1, unitPrice: 10000, taxRate: 10 }],
  payments: [], sendHistory: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
};

describe('analyzeInvoice', () => {
  it('UNSENT when not sent', () => {
    expect(analyzeInvoice({ ...base, sentAt: null }, '2026-01-10').status).toBe('UNSENT');
  });
  it('SENT before due date and DUE_TODAY on the day', () => {
    expect(analyzeInvoice(base, '2026-01-10').status).toBe('SENT');
    expect(analyzeInvoice(base, '2026-01-31').status).toBe('DUE_TODAY');
  });
  it('OVERDUE with day count', () => {
    const r = analyzeInvoice(base, '2026-02-07');
    expect(r.status).toBe('OVERDUE');
    expect(r.overdueDays).toBe(7);
  });
  it('PAID in full and PARTIAL for part payment', () => {
    expect(analyzeInvoice({ ...base, payments: [{ id: 'p', amount: 11000, paidAt: '2026-01-20' }] }, '2026-02-07').status).toBe('PAID');
    const part = analyzeInvoice({ ...base, payments: [{ id: 'p', amount: 5000, paidAt: '2026-01-20' }] }, '2026-01-10');
    expect(part.status).toBe('PARTIAL');
    expect(part.unpaid).toBe(6000);
  });
});
