import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Expense } from '@expense-tailor/shared';

const seedExpense: Expense = {
  amount: 1000,
  category: '消耗品費',
  createdAt: '2026-12-01T00:00:00.000Z',
  date: '2026-12-01',
  description: '見本の経費',
  hasReceipt: true,
  id: 'test-seed-1',
  matchedRule: null,
  payee: '見本商店',
  paymentMethod: 'cash',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

let dataDir: string;
let store: typeof import('./store.js');

beforeAll(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'expense-store-'));
  dataDir = path.join(root, 'data');
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.writeFile(path.join(root, 'src', 'seed.json'), JSON.stringify([seedExpense]), 'utf-8');
  process.env.APP_DATA_DIR = dataDir;
  store = await import('./store.js');
});

describe('store', () => {
  it('初回は seed から store.json を作る', async () => {
    const loaded = await store.loadExpenses();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.id).toBe('test-seed-1');
    const raw = await fs.readFile(path.join(dataDir, 'store.json'), 'utf-8');
    expect(JSON.parse(raw)).toHaveLength(1);
  });

  it('保存は原子的に行い、直前の内容を .bak に残す', async () => {
    const next: Expense = { ...seedExpense, amount: 2000, id: 'test-2' };
    await store.saveExpenses([seedExpense, next]);
    const backup = JSON.parse(await fs.readFile(path.join(dataDir, 'store.json.bak'), 'utf-8')) as Expense[];
    expect(backup).toHaveLength(1);
    const loaded = await store.loadExpenses();
    expect(loaded).toHaveLength(2);
  });

  it('壊れた store.json は空で返さず、退避してエラーを投げる', async () => {
    await fs.writeFile(path.join(dataDir, 'store.json'), '{broken json', 'utf-8');
    await expect(store.loadExpenses()).rejects.toThrow();
    const files = await fs.readdir(dataDir);
    expect(files.some((name) => name.startsWith('store.corrupt-'))).toBe(true);
  });
});
