import {
  copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BusinessProfile, Quote } from '@quote-maker/shared';

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '../../data');
export const storePath = join(dataDir, 'store.json');
// The seed is version-controlled; the live store is runtime data and is not.
const seedPath = join(dataDir, '..', 'seed.json');

export interface StoreData {
  quotes: Quote[];
  profile: BusinessProfile | null;
}

const emptyStore: StoreData = { quotes: [], profile: null };

function normalize(parsed: unknown): StoreData {
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as { quotes?: unknown; profile?: unknown };
    return {
      quotes: Array.isArray(obj.quotes) ? (obj.quotes as Quote[]) : [],
      profile: (obj.profile as BusinessProfile | null) ?? null,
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
    const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
    const quarantinePath = join(dataDir, `store.corrupt-${stamp}.json`);
    try { renameSync(storePath, quarantinePath); } catch (err) { console.error('[store] failed to quarantine corrupt store:', err); }
    console.error(`[store] store file was corrupt; moved to ${quarantinePath}`);
    throw new Error('データファイルが壊れていたため、退避して停止しました');
  }
}

// Atomic save: keep the previous content in store.json.bak, write to a
// temporary file, then rename over the store so a crash mid-write can never
// leave a half-written store behind.
function writeStore(data: StoreData): void {
  mkdirSync(dataDir, { recursive: true });
  if (existsSync(storePath)) copyFileSync(storePath, `${storePath}.bak`);
  const tmpPath = join(dataDir, `store.json.tmp-${process.pid}-${Date.now()}`);
  writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  renameSync(tmpPath, storePath);
}

export function loadStore(): StoreData {
  return readStore();
}

export function saveStore(data: StoreData): void {
  writeStore(data);
}

export function loadQuotes(): Quote[] {
  return readStore().quotes;
}

export function saveQuotes(quotes: Quote[]): void {
  const current = readStore();
  writeStore({ quotes, profile: current.profile });
}

export function loadProfile(): BusinessProfile | null {
  return readStore().profile;
}

export function saveProfile(profile: BusinessProfile | null): void {
  const current = readStore();
  writeStore({ quotes: current.quotes, profile });
}
