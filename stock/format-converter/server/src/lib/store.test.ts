import {
  existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

async function importStore(dir: string) {
  process.env.APP_DATA_DIR = dir;
  vi.resetModules();
  return import('./store.js');
}

describe('store safety', () => {
  it('builds the store from the seed on first load', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fc-store-'));
    const { loadStore, storePath } = await importStore(dir);
    const store = loadStore();
    expect(store.rules).toHaveLength(1);
    expect(store.rules[0].name).toBe('百貨店受注→出荷システム取込');
    expect(store.samples).toHaveLength(3);
    expect(existsSync(storePath)).toBe(true);
  });

  it('quarantines a corrupt store and throws instead of returning empty data', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fc-store-'));
    writeFileSync(join(dir, 'store.json'), '{broken json', 'utf-8');
    const { loadStore } = await importStore(dir);
    expect(() => loadStore()).toThrow();
    const files = readdirSync(dir);
    expect(files.some((f) => f.startsWith('store.corrupt-'))).toBe(true);
    expect(files).not.toContain('store.json');
  });

  it('restricts the store file to 0600 and the data folder to 0700', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fc-store-'));
    const { loadStore, storePath } = await importStore(dir);
    loadStore();
    expect(statSync(storePath).mode & 0o777).toBe(0o600);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
  });

  it('keeps the previous content in store.json.bak on save', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fc-store-'));
    const { loadStore, saveStore } = await importStore(dir);
    const store = loadStore();
    const before = readFileSync(join(dir, 'store.json'), 'utf-8');
    store.rules = [];
    saveStore(store);
    expect(readFileSync(join(dir, 'store.json.bak'), 'utf-8')).toBe(before);
    const saved = JSON.parse(readFileSync(join(dir, 'store.json'), 'utf-8'));
    expect(saved.rules).toEqual([]);
  });
});
