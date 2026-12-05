import {
  copyFileSync, existsSync, readFileSync, renameSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { Recipient, Template } from '@bulk-personal-send/shared';
import { dataDir } from './paths.js';
import { ensureDataDir, restrictFile } from './security.js';

export const storePath = join(dataDir, 'store.json');
// The seed is version-controlled; the live store is runtime data and is not.
// Tests may point BULK_PERSONAL_SEND_SEED_PATH at a fixture seed instead.
const seedPath = process.env.BULK_PERSONAL_SEND_SEED_PATH ?? join(dataDir, '..', 'seed.json');

export interface StoreData {
  recipients: Recipient[];
  files: string[];
  template: Template;
}

const emptyStore: StoreData = {
  recipients: [],
  files: [],
  template: { subject: '', body: '' },
};

function normalize(parsed: unknown): StoreData {
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as { recipients?: unknown; files?: unknown; template?: unknown };
    const tpl = obj.template && typeof obj.template === 'object'
      ? obj.template as { subject?: unknown; body?: unknown }
      : {};
    return {
      recipients: Array.isArray(obj.recipients) ? (obj.recipients as Recipient[]) : [],
      files: Array.isArray(obj.files) ? (obj.files as string[]) : [],
      template: {
        subject: typeof tpl.subject === 'string' ? tpl.subject : '',
        body: typeof tpl.body === 'string' ? tpl.body : '',
      },
    };
  }
  return { recipients: [], files: [], template: { subject: '', body: '' } };
}

function readStore(): StoreData {
  if (!existsSync(storePath)) {
    // First start: build the live store from the version-controlled seed.
    if (existsSync(seedPath)) {
      const seeded = normalize(JSON.parse(readFileSync(seedPath, 'utf-8')));
      writeStore(seeded);
      return seeded;
    }
    return { recipients: [], files: [], template: { subject: '', body: '' } };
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
    try { renameSync(storePath, quarantinePath); restrictFile(quarantinePath); } catch (err) { console.error('[store] failed to quarantine corrupt store:', err); }
    console.error(`[store] store file was corrupt; moved to ${quarantinePath}`);
    throw new Error('データファイルが壊れていたため、退避して停止しました');
  }
}

// Atomic save: keep the previous content in store.json.bak, write to a
// temporary file, then rename over the store so a crash mid-write can never
// leave a half-written store behind. The data directory stays 0700 and the
// store, its backup, and temporary files stay 0600.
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
// The current data is first copied to store.backup-<stamp>.json (0600), so a
// reset never destroys the only copy of the user's records.
// Returns null when no seed file exists.
export function resetStoreToSeed(): StoreData | null {
  if (!existsSync(seedPath)) return null;
  const seeded = normalize(JSON.parse(readFileSync(seedPath, 'utf-8')));
  if (existsSync(storePath)) {
    ensureDataDir();
    const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
    const backupPath = join(dataDir, `store.backup-${stamp}.json`);
    copyFileSync(storePath, backupPath);
    restrictFile(backupPath);
  }
  writeStore(seeded);
  return seeded;
}
