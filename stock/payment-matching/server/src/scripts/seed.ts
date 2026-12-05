import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BankEntry, NameMapping, Receivable } from '@payment-matching/shared';
import { saveStore, type StoreData } from '../lib/store.js';

function offset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

// すべて架空の見本データ。正規化で合う例・分割入金・金額違い・同額の請求が
// 複数ある例・対応表が要る例・相手不明の入金を、ひととおり含めている。
const receivables: Receivable[] = [
  { id: randomUUID(), clientName: '株式会社アオゾラショウテン', amount: 88000, dueDate: offset(10), invoiceNumber: 'SEIKYU-001' },
  { id: randomUUID(), clientName: '合同会社みなとこうぼう', amount: 110000, dueDate: offset(12), invoiceNumber: 'SEIKYU-002' },
  { id: randomUUID(), clientName: 'さくらじゅく', amount: 33000, dueDate: offset(5), invoiceNumber: 'SEIKYU-003' },
  { id: randomUUID(), clientName: '有限会社タンポポウンソウ', amount: 54000, dueDate: offset(7), invoiceNumber: 'SEIKYU-004' },
  { id: randomUUID(), clientName: '株式会社ひまわり食品', amount: 72000, dueDate: offset(15), invoiceNumber: 'SEIKYU-005' },
  { id: randomUUID(), clientName: 'かもめいんさつ', amount: 20000, dueDate: offset(3), invoiceNumber: 'SEIKYU-006' },
  { id: randomUUID(), clientName: 'かもめいんさつ', amount: 20000, dueDate: offset(18), invoiceNumber: 'SEIKYU-007' },
  { id: randomUUID(), clientName: '山田電気設備', amount: 45000, dueDate: offset(9), invoiceNumber: 'SEIKYU-008' },
];

const bankEntries: BankEntry[] = [
  // 半角カタカナの名義 → 正規化で「株式会社アオゾラショウテン」に合う。
  { id: randomUUID(), date: offset(-2), name: 'ｱｵｿﾞﾗｼｮｳﾃﾝ', amount: 88000 },
  // 分割入金（60,000 + 50,000 = 110,000）。片方は空白入りの表記。
  { id: randomUUID(), date: offset(-3), name: 'ミナトコウボウ', amount: 60000 },
  { id: randomUUID(), date: offset(-1), name: 'ミナト コウボウ', amount: 50000 },
  // ひらがなの名義 → カタカナ化で「さくらじゅく」に合う。
  { id: randomUUID(), date: offset(-4), name: 'さくらじゅく', amount: 33000 },
  // 金額が 4,000 円足りない → 要確認。
  { id: randomUUID(), date: offset(-2), name: 'タンポポウンソウ', amount: 50000 },
  // 同額の請求が2件ある相手からの入金が1件だけ → どちらか決められず要確認。
  { id: randomUUID(), date: offset(-1), name: 'カモメインサツ', amount: 20000 },
  // 読み方が違うため、名寄せ対応表で結び付ける例。
  { id: randomUUID(), date: offset(-5), name: 'ヤマダデンキセツビ', amount: 45000 },
  // 相手が分からない入金 → 要確認。
  { id: randomUUID(), date: offset(-1), name: 'ナゾノフリコミ', amount: 9999 },
];

const mappings: NameMapping[] = [
  { id: randomUUID(), bankName: 'ヤマダデンキセツビ', clientName: '山田電気設備' },
];

const data: StoreData = { bankEntries, receivables, mappings };
saveStore(data);

// 初回起動時に store が無い場合は server/seed.json から作られる。
// seed の内容と store の初期状態を一致させるため、同じ内容を書き出す。
const seedPath = join(dirname(fileURLToPath(import.meta.url)), '../../seed.json');
writeFileSync(seedPath, `${JSON.stringify(data, null, 2)}\n`, 'utf-8');
console.log(`seeded ${receivables.length} receivables, ${bankEntries.length} bank entries, ${mappings.length} mappings`);
