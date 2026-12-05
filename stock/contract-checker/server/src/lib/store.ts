import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_STANDARD_TERMS,
  type CheckRecord,
  type StandardTerms,
} from '@contract-checker/shared';
import { seedStore, type StoreData } from '../seed.js';

export type { StoreData };

// 実行時データの置き場所。テスト用に APP_DATA_DIR で差し替えられる。
export const dataDir =
  process.env.APP_DATA_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), '../../data');
export const storePath = join(dataDir, 'store.json');
const backupPath = join(dataDir, 'store.json.bak');

function quarantineCorruptFile(): void {
  // 壊れたファイルを store.corrupt-<日時>.json へ退避する（空データで上書きしない）
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  try {
    renameSync(storePath, join(dataDir, `store.corrupt-${stamp}.json`));
  } catch {
    // 退避できなくても、呼び出し側でエラーを投げる
  }
}

function readStore(): StoreData {
  if (!existsSync(storePath)) {
    // 初回起動: seed から実行時データを作る
    const initial: StoreData = {
      records: [],
      standards: { ...seedStore.standards },
    };
    writeStore(initial);
    return initial;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(storePath, 'utf-8'));
  } catch {
    quarantineCorruptFile();
    throw new Error(
      'データファイル（store.json）が壊れています。壊れたファイルは退避しました。内容を確認してください。',
    );
  }
  if (!parsed || typeof parsed !== 'object') {
    quarantineCorruptFile();
    throw new Error(
      'データファイル（store.json）の形が正しくありません。壊れたファイルは退避しました。内容を確認してください。',
    );
  }
  const obj = parsed as { records?: unknown; standards?: unknown };
  return {
    records: Array.isArray(obj.records) ? (obj.records as CheckRecord[]) : [],
    standards: (obj.standards as StandardTerms | undefined) ?? DEFAULT_STANDARD_TERMS,
  };
}

function writeStore(data: StoreData): void {
  mkdirSync(dataDir, { recursive: true });
  // 直前の内容をバックアップに残す
  if (existsSync(storePath)) {
    copyFileSync(storePath, backupPath);
  }
  // 一時ファイルへ書いてからリネームする（原子的な保存）
  const tmpPath = join(dataDir, `store.json.tmp-${process.pid}`);
  writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  renameSync(tmpPath, storePath);
}

export function loadStore(): StoreData {
  return readStore();
}

export function saveStore(data: StoreData): void {
  writeStore(data);
}

export function loadRecords(): CheckRecord[] {
  return readStore().records;
}

export function saveRecords(records: CheckRecord[]): void {
  const current = readStore();
  writeStore({ records, standards: current.standards });
}

export function loadStandards(): StandardTerms {
  return readStore().standards;
}

export function saveStandards(standards: StandardTerms): void {
  const current = readStore();
  writeStore({ records: current.records, standards });
}
