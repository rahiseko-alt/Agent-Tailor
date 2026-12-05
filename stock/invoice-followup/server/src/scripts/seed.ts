import { randomUUID } from 'node:crypto';
import type { Invoice } from '@invoice-tailor/shared';
import { saveStore } from '../lib/store.js';
import { clearMailPassword } from '../lib/mail-secret.js';

function offset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const now = new Date().toISOString();
const common = {
  issuerName: 'サンプル個人事業主',
  issuerRegistrationNumber: 'T1234567890123',
  bankAccount: 'サンプル銀行 本店 普通 1234567',
  sendHistory: [] as Invoice['sendHistory'],
  createdAt: now, updatedAt: now,
};

const seed: Invoice[] = [
  {
    ...common, id: randomUUID(), clientName: '株式会社あおぞら商店', clientContact: 'keiri@example.com',
    issueDate: offset(-3), dueDate: offset(11), sentAt: offset(-3),
    lines: [
      { description: 'Webサイト更新作業', quantity: 1, unitPrice: 80000, taxRate: 10 },
      { description: '軽食（軽減税率）', quantity: 10, unitPrice: 800, taxRate: 8 },
    ],
    payments: [],
  },
  {
    ...common, id: randomUUID(), clientName: '合同会社みなとデザイン室', clientContact: 'info@example.com',
    issueDate: offset(-24), dueDate: offset(-10), sentAt: offset(-24),
    lines: [{ description: '業務改善コンサルティング', quantity: 2, unitPrice: 50000, taxRate: 10 }],
    payments: [],
  },
  {
    ...common, id: randomUUID(), clientName: 'さくら学習塾', clientContact: 'sakura@example.com',
    issueDate: offset(-20), dueDate: offset(-5), sentAt: offset(-20),
    lines: [{ description: '教材作成', quantity: 1, unitPrice: 30000, taxRate: 10 }],
    payments: [{ id: randomUUID(), amount: 33000, paidAt: offset(-4), note: '全額入金' }],
  },
];

// Seed resets the whole store: sample invoices, no SMTP settings, no send history.
saveStore({ invoices: seed, settings: null });
clearMailPassword();
console.log(`seeded ${seed.length} invoices`);
