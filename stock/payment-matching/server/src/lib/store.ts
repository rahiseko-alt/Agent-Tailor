import {
  chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { BankEntry, NameMapping, Receivable } from '@payment-matching/shared';
import { dataDir } from './paths.js';

export const storePath = join(dataDir, 'store.json');
// The seed is version-controlled; the live store is runtime data and is not.
const seedPath = join(dataDir, '..', 'seed.json');

export interface StoreData {
  bankEntries: BankEntry[];
  receivables: Receivable[];
  mappings: NameMapping[];
}

const emptyStore: StoreData = { bankEntries: [], receivables: [], mappings: [] };

// Runtime files hold customer data: the data directory is owner-only (0700)
// and every file in it is owner read/write only (0600). mkdir/write modes
// alone are not enough because the umask can widen them, so chmod explicitly.
function ensureDataDir(): void {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  try { chmodSync(dataDir, 0o700); } catch { /* filesystems without modes */ }
}

function restrictFile(path: string): void {
  try { chmodSync(path, 0o600); } catch { /* filesystems without modes */ }
}

function stamp(): string {
  return new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
}

function normalize(parsed: unknown): StoreData {
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as { bankEntries?: unknown; receivables?: unknown; mappings?: unknown };
    return {
      bankEntries: Array.isArray(obj.bankEntries) ? (obj.bankEntries as BankEntry[]) : [],
      receivables: Array.isArray(obj.receivables) ? (obj.receivables as Receivable[]) : [],
      mappings: Array.isArray(obj.mappings) ? (obj.mappings as NameMapping[]) : [],
    };
  }
  return { ...emptyStore };
}

function readStore(): StoreData {
  if (!existsSync(storePath)) {
    // First start: build the live store from the version-controlled seed.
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
    // Never silently fall back to empty data: a later save would overwrite
    // the real records. Quarantine the broken file and stop with an error.
    const quarantinePath = join(dataDir, `store.corrupt-${stamp()}.json`);
    try { renameSync(storePath, quarantinePath); restrictFile(quarantinePath); } catch (err) { console.error('[store] failed to quarantine corrupt store:', err); }
    console.error(`[store] store file was corrupt; moved to ${quarantinePath}`);
    throw new Error('データファイルが壊れていたため、退避して停止しました');
  }
}

// Atomic save: keep the previous content in store.json.bak, write to a
// temporary file, then rename over the store so a crash mid-write can never
// leave a half-written store behind.
function writeStore(data: StoreData): void {
  ensureDataDir();
  if (existsSync(storePath)) {
    copyFileSync(storePath, `${storePath}.bak`);
    restrictFile(`${storePath}.bak`);
  }
  const tmpPath = join(dataDir, `store.json.tmp-${process.pid}-${Date.now()}`);
  writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
  renameSync(tmpPath, storePath);
  restrictFile(storePath);
}

export function loadStore(): StoreData {
  return readStore();
}

export function saveStore(data: StoreData): void {
  writeStore(data);
}

// Restore the live store to the version-controlled seed (sample data).
// The current data is first copied to store.backup-<日時>.json so a reset
// can always be undone by hand. Returns null when no seed file exists.
export function resetStoreToSeed(): StoreData | null {
  if (!existsSync(seedPath)) return null;
  if (existsSync(storePath)) {
    ensureDataDir();
    const backupPath = join(dataDir, `store.backup-${stamp()}.json`);
    copyFileSync(storePath, backupPath);
    restrictFile(backupPath);
  }
  const seeded = normalize(JSON.parse(readFileSync(seedPath, 'utf-8')));
  writeStore(seeded);
  return seeded;
}
