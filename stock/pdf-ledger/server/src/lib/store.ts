import {
  copyFileSync, existsSync, readFileSync, renameSync,
} from 'node:fs';
import { join } from 'node:path';
import type { LedgerDocument, Settings } from '@pdf-ledger/shared';
import { dataDir } from './security.js';
import { chmodPrivateFile, ensurePrivateDir, writePrivateFile } from './file-perms.js';

export const storePath = join(dataDir, 'store.json');
export const uploadsDir = join(dataDir, 'uploads');
// The seed is version-controlled; the live store is runtime data and is not.
const seedPath = join(dataDir, '..', 'seed.json');

export interface StoreData {
  documents: LedgerDocument[];
  settings: Settings;
}

const fallbackSettings: Settings = {
  bankAccountName: '普通預金',
  accountRules: [],
  formats: [
    {
      name: '標準（日付・摘要・出金・入金・残高）',
      dateMaxX: 120, withdrawalMinX: 305, withdrawalMaxX: 398,
      depositMinX: 398, depositMaxX: 486, balanceMinX: 486,
    },
  ],
};

const emptyStore: StoreData = { documents: [], settings: fallbackSettings };

function normalize(parsed: unknown): StoreData {
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as { documents?: unknown; settings?: unknown };
    const settings = (obj.settings as Settings | undefined) ?? fallbackSettings;
    return {
      documents: Array.isArray(obj.documents) ? (obj.documents as LedgerDocument[]) : [],
      settings: {
        bankAccountName: settings.bankAccountName ?? fallbackSettings.bankAccountName,
        accountRules: Array.isArray(settings.accountRules) ? settings.accountRules : [],
        formats: Array.isArray(settings.formats) && settings.formats.length > 0
          ? settings.formats
          : fallbackSettings.formats,
      },
    };
  }
  return { documents: [], settings: fallbackSettings };
}

function readStore(): StoreData {
  if (!existsSync(storePath)) {
    // First start: build the live store from the version-controlled seed.
    if (existsSync(seedPath)) {
      const seeded = normalize(JSON.parse(readFileSync(seedPath, 'utf-8')));
      writeStore(seeded);
      return seeded;
    }
    return { documents: [], settings: fallbackSettings };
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
    try {
      renameSync(storePath, quarantinePath);
      chmodPrivateFile(quarantinePath);
    } catch (err) { console.error('[store] failed to quarantine corrupt store:', err); }
    console.error(`[store] store file was corrupt; moved to ${quarantinePath}`);
    throw new Error('データファイルが壊れていたため、退避して停止しました');
  }
}

// Atomic save: keep the previous content in store.json.bak, write to a
// temporary file, then rename over the store so a crash mid-write can never
// leave a half-written store behind. The data directory is 0700 and every
// file in it is 0600: the store holds customer information.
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

export function loadSettings(): Settings {
  return readStore().settings;
}

export function saveSettings(settings: Settings): void {
  const current = readStore();
  writeStore({ documents: current.documents, settings });
}

export function loadDocuments(): LedgerDocument[] {
  return readStore().documents;
}

export function saveDocuments(documents: LedgerDocument[]): void {
  const current = readStore();
  writeStore({ documents, settings: current.settings });
}
