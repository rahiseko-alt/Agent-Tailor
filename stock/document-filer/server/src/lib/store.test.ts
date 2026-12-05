import {
  existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// store の読み先を一時フォルダに向けてから読み込む（本物のデータを触らない）。
const dir = mkdtempSync(join(tmpdir(), 'document-filer-store-'));
process.env.DOCUMENT_FILER_DATA_DIR = dir;

const { loadStore, saveStore, storePath } = await import('./store.js');

const sample = {
  rules: [{ id: 'r1', name: '請求書', keywords: ['請求書'], docType: '請求書', folderPattern: '{年月}/{種別}' }],
  ledger: [],
};

describe('store safety', () => {
  it('starts empty when neither store nor seed exists', () => {
    expect(loadStore()).toEqual({ rules: [], ledger: [] });
  });

  it('round-trips saved data', () => {
    saveStore(sample);
    expect(loadStore()).toEqual(sample);
  });

  it('keeps the previous content in store.json.bak on save', () => {
    saveStore({
      ...sample,
      ledger: [{ id: 'l1', originalName: 'a.pdf', newName: 'b.pdf', destination: '2026-12/b.pdf', executedAt: '2026-12-03T00:00:00.000Z' }],
    });
    expect(existsSync(`${storePath}.bak`)).toBe(true);
    const bak = JSON.parse(readFileSync(`${storePath}.bak`, 'utf-8'));
    expect(bak.ledger).toEqual([]);
  });

  it('restricts permissions: data dir 0700, store and backup files 0600', () => {
    saveStore(sample);
    const mode = (p: string) => statSync(p).mode & 0o777;
    expect(mode(dir)).toBe(0o700);
    expect(mode(storePath)).toBe(0o600);
    expect(mode(`${storePath}.bak`)).toBe(0o600);
  });

  it('quarantines a corrupt store and throws instead of returning empty data', () => {
    writeFileSync(storePath, '{ this is not json', 'utf-8');
    expect(() => loadStore()).toThrow();
    expect(existsSync(storePath)).toBe(false);
    const quarantined = readdirSync(dir).filter((f) => f.startsWith('store.corrupt-'));
    expect(quarantined.length).toBe(1);
  });
});
