import { randomUUID } from 'node:crypto';
import type { BusinessProfile, Quote } from '@quote-maker/shared';
import { saveStore } from '../lib/store.js';

function offset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const now = new Date().toISOString();

const profile: BusinessProfile = {
  businessName: 'サンプル個人事業主',
  registrationNumber: 'T1234567890123',
  bankAccount: 'サンプル銀行 本店 普通 1234567',
  defaultValidDays: 14,
  termsNote: 'お支払い期限は請求書発行月の翌月末日です。振込手数料はご負担ください。',
};

const seed: Quote[] = [
  {
    id: randomUUID(), clientName: '株式会社あおぞら商店', clientContact: 'keiri@example.com',
    title: 'Webサイトリニューアル見積', issueDate: offset(-2), validUntil: offset(12), sentAt: offset(-2),
    status: 'SENT',
    lines: [
      { description: 'デザイン制作', quantity: 1, unitPrice: 120000, taxRate: 10 },
      { description: '軽食（打ち合わせ用・軽減税率）', quantity: 10, unitPrice: 800, taxRate: 8 },
    ],
    createdAt: now, updatedAt: now,
  },
  {
    id: randomUUID(), clientName: '合同会社みなとデザイン室', clientContact: 'info@example.com',
    title: '業務改善コンサルティング見積', issueDate: offset(-3), validUntil: offset(11), sentAt: offset(-3),
    status: 'ACCEPTED',
    lines: [{ description: '業務改善コンサルティング', quantity: 2, unitPrice: 50000, taxRate: 10 }],
    createdAt: now, updatedAt: now,
  },
  {
    id: randomUUID(), clientName: 'さくら学習塾',
    title: '教材作成の見積', issueDate: offset(-1),
    status: 'DRAFT', sentAt: null,
    lines: [{ description: '教材作成', quantity: 1, unitPrice: 30000, taxRate: 10 }],
    createdAt: now, updatedAt: now,
  },
  {
    id: randomUUID(), clientName: 'みどり食堂', clientContact: 'midori@example.com',
    title: '店舗メニュー改訂の見積', issueDate: offset(-20), validUntil: offset(-5), sentAt: offset(-20),
    status: 'SENT',
    lines: [{ description: 'メニュー表デザイン', quantity: 1, unitPrice: 45000, taxRate: 10 }],
    createdAt: now, updatedAt: now,
  },
];

// Seed resets the whole store: the sample business profile and sample quotes,
// all fictional, with dates relative to the run day.
saveStore({ quotes: seed, profile });
console.log(`seeded ${seed.length} quotes and 1 business profile`);
