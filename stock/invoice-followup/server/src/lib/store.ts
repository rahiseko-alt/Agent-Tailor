import {
  copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Invoice, SmtpSettings } from '@invoice-tailor/shared';

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '../../data');
export const storePath = join(dataDir, 'store.json');
// The seed is version-controlled; the live store is runtime data and is not.
const seedPath = join(dataDir, '..', 'seed.json');

// SMTP settings as kept in the store: everything except the password, which
// lives in its own secret file (see mail-secret.ts).
export type StoredSmtpSettings = Omit<SmtpSettings, 'password'>;

export interface StoreData {
  invoices: Invoice[];
  settings: StoredSmtpSettings | null;
}

const emptyStore: StoreData = { invoices: [], settings: null };

function normalize(parsed: unknown): StoreData {
  // Backward compatibility: the old format was a bare array of invoices.
  if (Array.isArray(parsed)) return { invoices: parsed as Invoice[], settings: null };
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as { invoices?: unknown; settings?: unknown };
    const rawSettings = (obj.settings as (StoredSmtpSettings & { password?: unknown }) | null) ?? null;
    let settings: StoredSmtpSettings | null = null;
    if (rawSettings) {
      // A password must never stay in the store; drop it on read. The mail
      // secret file is the only place a password is kept.
      const { password: _dropped, ...rest } = rawSettings;
      settings = rest;
    }
    return {
      invoices: Array.isArray(obj.invoices) ? (obj.invoices as Invoice[]) : [],
      settings,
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

export function loadInvoices(): Invoice[] {
  return readStore().invoices;
}

export function saveInvoices(invoices: Invoice[]): void {
  const current = readStore();
  writeStore({ invoices, settings: current.settings });
}

export function loadSettings(): StoredSmtpSettings | null {
  return readStore().settings;
}

export function saveSettings(settings: StoredSmtpSettings | null): void {
  const current = readStore();
  writeStore({ invoices: current.invoices, settings });
}
