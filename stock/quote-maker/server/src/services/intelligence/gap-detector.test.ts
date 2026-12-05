import { describe, it, expect } from 'vitest';
import { detectGaps } from './gap-detector.js';
import type { BusinessProfile, Quote } from '@quote-maker/shared';

const quote: Quote = {
  id: 'q1', clientName: '株式会社あおぞら商店', clientContact: 'keiri@example.com',
  title: '見積', issueDate: '2026-12-01', validUntil: '2026-12-15', sentAt: null,
  status: 'DRAFT',
  lines: [{ description: '作業', quantity: 1, unitPrice: 10000, taxRate: 10 }],
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
};

const profile: BusinessProfile = {
  businessName: 'サンプル個人事業主',
  registrationNumber: 'T1234567890123',
  bankAccount: 'サンプル銀行 本店 普通 1234567',
  defaultValidDays: 14,
};

describe('detectGaps', () => {
  it('returns no gaps for a complete quote and profile', () => {
    expect(detectGaps(quote, profile)).toEqual([]);
  });
  it('detects profile gaps when the profile is missing entirely', () => {
    expect(detectGaps(quote, null).map((g) => g.code)).toEqual([
      'NO_ISSUER_NAME', 'NO_REGISTRATION_NUMBER', 'NO_BANK_ACCOUNT',
    ]);
  });
  it('detects quote-side gaps', () => {
    const empty: Quote = { ...quote, validUntil: undefined, clientContact: undefined, lines: [] };
    expect(detectGaps(empty, profile).map((g) => g.code)).toEqual([
      'NO_VALID_UNTIL', 'NO_LINES', 'NO_CLIENT_CONTACT',
    ]);
  });
});
