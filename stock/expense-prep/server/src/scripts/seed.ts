import { saveExpenses } from '../lib/store.js';

function daysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

function seedId(prefix: string): string {
  return `seed-${prefix}`;
}

async function main(): Promise<void> {
  const now = new Date().toISOString();
  await saveExpenses([
    {
      amount: 12800, category: '旅費交通費', createdAt: now, date: daysAgo(3),
      description: '新幹線で出張', hasReceipt: true, id: seedId('travel'),
      matchedRule: '旅費交通費: 交通・出張・宿泊の語句', payee: 'JR東海', paymentMethod: 'cash', updatedAt: now,
    },
    {
      amount: 9800, category: '通信費', createdAt: now, date: daysAgo(10),
      description: '携帯電話の料金', hasReceipt: true, id: seedId('phone'),
      matchedRule: '通信費: 携帯・回線・電話の語句', payee: '携帯会社', paymentMethod: 'bank', updatedAt: now,
    },
    {
      amount: 4500, category: '未分類', createdAt: now, date: daysAgo(5),
      description: 'XYZサービス利用料', hasReceipt: true, id: seedId('unclassified'),
      matchedRule: null, payee: 'XYZサービス', paymentMethod: 'bank', updatedAt: now,
    },
    {
      amount: 2400, category: '会議費', createdAt: now, date: daysAgo(2),
      description: 'カフェで打ち合わせ', hasReceipt: false, id: seedId('no-receipt'),
      matchedRule: '会議費: 会議・打ち合わせ・会食の語句', payee: 'カフェ', paymentMethod: 'cash', updatedAt: now,
    },
  ]);
  console.log('seeded 4 expenses');
}

main().catch((err) => { console.error(err); process.exit(1); });
