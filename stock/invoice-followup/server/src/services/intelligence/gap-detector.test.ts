import { describe, it, expect } from 'vitest';
import { detectGaps } from './gap-detector.js';
import type { Invoice } from '@invoice-tailor/shared';

const full: Invoice = {
  id: 'x', clientName: 'A', clientContact: 'a@example.com', issuerName: 'B',
  issuerRegistrationNumber: 'T1234567890123', bankAccount: '〇〇銀行 普通 1234567',
  issueDate: '2026-01-01', dueDate: '2026-01-31', sentAt: '2026-01-02',
  lines: [{ description: 'a', quantity: 1, unitPrice: 1000, taxRate: 10 }],
  payments: [], sendHistory: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
};

describe('detectGaps', () => {
  it('returns no gaps for a complete invoice', () => {
    expect(detectGaps(full)).toEqual([]);
  });
  it('detects all five gap types', () => {
    const empty: Invoice = { ...full, issuerRegistrationNumber: undefined, bankAccount: undefined, dueDate: undefined, clientContact: undefined, lines: [] };
    expect(detectGaps(empty).map((g) => g.code)).toEqual([
      'NO_REGISTRATION_NUMBER', 'NO_BANK_ACCOUNT', 'NO_DUE_DATE', 'NO_LINES', 'NO_CLIENT_CONTACT',
    ]);
  });
});
