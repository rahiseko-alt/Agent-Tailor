import {
  copyFileSync, existsSync, readFileSync, renameSync,
} from 'node:fs';
import { join } from 'node:path';
import type { FilingRule, LedgerEntry } from '@document-filer/shared';
import { dataDir } from './paths.js';
import { chmodPrivateFile, ensurePrivateDir, writePrivateFile } from './file-perms.js';

export const storePath = join(dataDir, 'store.json');
// seed は版管理する。動かしている間の store は実行時データで、版管理しない。
const seedPath = join(dataDir, '..', 'seed.json');

export interface StoreData {
  rules: FilingRule[];
  ledger: LedgerEntry[];
}

const emptyStore: StoreData = { rules: [], ledger: [] };

function normalize(parsed: unknown): StoreData {
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as { rules?: unknown; ledger?: unknown };
    return {
      rules: Array.isArray(obj.rules) ? (obj.rules as FilingRule[]) : [],
      ledger: Array.isArray(obj.ledger) ? (obj.ledger as LedgerEntry[]) : [],
    };
  }
  return { rules: [], ledger: [] };
}

function readStore(): StoreData {
  if (!existsSync(storePath)) {
    // 初回起動: 版管理している seed から実行時 store を作る。
    if (existsSync(seedPath)) {
      const seeded = normalize(JSON.parse(readFileSync(seedPath, 'utf-8')));
      writeStore(seeded);
      return seeded;
    }
    return { ...emptyStore };
  }
  let raw: string;
  try {
    raw = readFileSync(storePath, 'utf-8');
  } catch (err) {
    console.error('[store] failed to read store file:', err);
    throw new Error('データファイルを読めませんでした');
  }
  try {
    return normalize(JSON.parse(raw));
  } catch {
    // 壊れたときに空データを返すと、次の保存で本物の記録を上書きしてしまう。
    // 壊れたファイルを退避して、エラーで止める。
    const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
    const quarantinePath = join(dataDir, `store.corrupt-${stamp}.json`);
    try {
      renameSync(storePath, quarantinePath);
      chmodPrivateFile(quarantinePath);
    } catch (err) {
      console.error('[store] failed to quarantine corrupt store:', err);
    }
    console.error(`[store] store file was corrupt; moved to ${quarantinePath}`);
    throw new Error('データファイルが壊れていたため、退避して停止しました');
  }
}

// 原子的な保存: 直前の内容を store.json.bak に残し、一時ファイルに書いてから
// リネームで差し替える。途中で止まっても半端なファイルが残らない。
// データ置き場はフォルダ 0700、ファイルは 0600 に権限を絞る。
function writeStore(data: StoreData): void {
  ensurePrivateDir(dataDir);
  if (existsSync(storePath)) {
    copyFileSync(storePath, `${storePath}.bak`);
    chmodPrivateFile(`${storePath}.bak`);
  }
  const tmpPath = join(dataDir, `store.json.tmp-${process.pid}-${Date.now()}`);
  writePrivateFile(tmpPath, JSON.stringify(data, null, 2));
  renameSync(tmpPath, storePath);
  chmodPrivateFile(storePath);
}

export function loadStore(): StoreData {
  return readStore();
}

export function saveStore(data: StoreData): void {
  writeStore(data);
}

// 実行時 store を seed（見本データ）に戻す。seed が無ければ null。
export function resetStoreToSeed(): StoreData | null {
  if (!existsSync(seedPath)) return null;
  const seeded = normalize(JSON.parse(readFileSync(seedPath, 'utf-8')));
  writeStore(seeded);
  return seeded;
}
