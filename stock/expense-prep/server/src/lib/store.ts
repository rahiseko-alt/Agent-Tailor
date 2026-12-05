import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExpenseSchema } from '@expense-tailor/shared';
import type { Expense } from '@expense-tailor/shared';

// 実行時データの置き場所。テストでは APP_DATA_DIR で差し替えられる。
const dataDir = process.env.APP_DATA_DIR
  ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
const storePath = path.join(dataDir, 'store.json');
const backupPath = path.join(dataDir, 'store.json.bak');
// 初期データ（seed）は Git管理対象の別ファイルに分離する。実行時データはここから作る。
const seedPath = path.join(path.dirname(dataDir), 'src', 'seed.json');

function parseExpenses(raw: string): Expense[] {
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) throw new Error('store data is not an array');
  return parsed.flatMap((item) => {
    const checked = ExpenseSchema.safeParse(item);
    return checked.success ? [checked.data] : [];
  });
}

async function loadSeedExpenses(): Promise<Expense[]> {
  const raw = await fs.readFile(seedPath, 'utf-8');
  return parseExpenses(raw);
}

export async function loadExpenses(): Promise<Expense[]> {
  let raw: string;
  try {
    raw = await fs.readFile(storePath, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      // 初回起動: seed から実行時データを作る。
      const seed = await loadSeedExpenses();
      await saveExpenses(seed);
      return seed;
    }
    throw err;
  }
  try {
    return parseExpenses(raw);
  } catch {
    // 壊れたデータを空として扱うと、次の保存で既存データが消える。
    // 別ファイルへ退避してからエラーを投げ、利用者に気づかせる。
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const corruptPath = path.join(dataDir, `store.corrupt-${stamp}.json`);
    await fs.rename(storePath, corruptPath).catch(() => undefined);
    throw new Error(`データファイルが壊れていたため ${path.basename(corruptPath)} へ退避しました`);
  }
}

export async function saveExpenses(expenses: Expense[]): Promise<void> {
  await fs.mkdir(dataDir, { recursive: true });
  // 直前の内容をバックアップに残してから、一時ファイル経由で原子的に差し替える。
  await fs.copyFile(storePath, backupPath).catch(() => undefined);
  const tmpPath = path.join(dataDir, `store.json.tmp-${process.pid}`);
  await fs.writeFile(tmpPath, JSON.stringify(expenses, null, 2), 'utf-8');
  await fs.rename(tmpPath, storePath);
}

export function sortExpenses(expenses: Expense[]): Expense[] {
  return [...expenses].sort((a, b) => {
    const dateA = a.date ?? '';
    const dateB = b.date ?? '';
    return dateA < dateB ? 1 : dateA > dateB ? -1 : 0;
  });
}

export function getDataDir(): string {
  return dataDir;
}
