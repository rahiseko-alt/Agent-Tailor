import { describe, it, expect } from 'vitest';
import { formatInvoiceCsv } from './invoice-csv-formatter.js';
import type { BusinessProfile, Quote } from '@quote-maker/shared';

const quote: Quote = {
  id: 'q1', clientName: '株式会社あおぞら商店', clientContact: 'keiri@example.com',
  title: 'Webサイト更新', issueDate: '2026-12-01', validUntil: '2026-12-15', sentAt: '2026-12-01',
  status: 'ACCEPTED',
  lines: [
    { description: '更新作業', quantity: 2, unitPrice: 10000, taxRate: 10 },
    { description: '軽食', quantity: 3, unitPrice: 1000, taxRate: 8 },
  ],
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
};

const profile: BusinessProfile = {
  businessName: 'サンプル個人事業主', registrationNumber: 'T1234567890123',
  bankAccount: 'サンプル銀行 本店 普通 1234567', defaultValidDays: 14,
};

describe('formatInvoiceCsv', () => {
  it('contains the lines and the floored totals', () => {
    const csv = formatInvoiceCsv(quote, profile);
    expect(csv).toContain('株式会社あおぞら商店');
    expect(csv).toContain('T1234567890123');
    expect(csv).toContain('"更新作業","2","10000","10%","20000"');
    expect(csv).toContain('"合計（税込）","25240"');
  });
  it('still formats when the profile is missing (graceful degradation)', () => {
    const csv = formatInvoiceCsv(quote, null);
    expect(csv).toContain('"発行者",""');
    expect(csv).toContain('"合計（税込）","25240"');
  });
});
