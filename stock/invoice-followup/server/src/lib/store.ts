import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Invoice, SmtpSettings } from '@invoice-tailor/shared';

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '../../data');
export const storePath = join(dataDir, 'store.json');

export interface StoreData {
  invoices: Invoice[];
  settings: SmtpSettings | null;
}

const emptyStore: StoreData = { invoices: [], settings: null };

function readStore(): StoreData {
  if (!existsSync(storePath)) return { ...emptyStore };
  try {
    const parsed: unknown = JSON.parse(readFileSync(storePath, 'utf-8'));
    // Backward compatibility: the old format was a bare array of invoices.
    if (Array.isArray(parsed)) return { invoices: parsed as Invoice[], settings: null };
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as { invoices?: unknown; settings?: unknown };
      return {
        invoices: Array.isArray(obj.invoices) ? (obj.invoices as Invoice[]) : [],
        settings: (obj.settings as SmtpSettings | null) ?? null,
      };
    }
    return { ...emptyStore };
  } catch {
    return { ...emptyStore }; // graceful degradation: return partial (empty) rather than crash
  }
}

function writeStore(data: StoreData): void {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(storePath, JSON.stringify(data, null, 2), 'utf-8');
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

export function loadSettings(): SmtpSettings | null {
  return readStore().settings;
}

export function saveSettings(settings: SmtpSettings | null): void {
  const current = readStore();
  writeStore({ invoices: current.invoices, settings });
}
