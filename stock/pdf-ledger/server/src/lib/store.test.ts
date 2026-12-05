import {
  existsSync, mkdtempSync, readdirSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { StoreData } from './store.js';

const dataDir = mkdtempSync(join(tmpdir(), 'pdf-ledger-store-'));
process.env.PDF_LEDGER_DATA_DIR = dataDir;

let store: typeof import('./store.js');

beforeAll(async () => {
  store = await import('./store.js');
});

const sample: StoreData = {
  documents: [],
  settings: {
    bankAccountName: '普通預金',
    accountRules: [{ keyword: '家賃', account: '地代家賃', side: 'withdrawal' }],
    formats: [{
      name: '標準', dateMaxX: 120, withdrawalMinX: 305, withdrawalMaxX: 398,
      depositMinX: 398, depositMaxX: 486, balanceMinX: 486,
    }],
  },
};

describe('store', () => {
  it('returns an empty store when no file exists yet', () => {
    const loaded = store.loadStore();
    expect(loaded.documents).toEqual([]);
    expect(loaded.settings.bankAccountName).toBe('普通預金');
  });

  it('round-trips data and keeps the previous content in a .bak file', () => {
    store.saveStore(sample);
    expect(store.loadStore()).toEqual(sample);
    expect(existsSync(join(dataDir, 'store.json.bak'))).toBe(false);
    const changed: StoreData = { ...sample, documents: [] };
    changed.settings = { ...sample.settings, bankAccountName: '当座預金' };
    store.saveStore(changed);
    expect(existsSync(join(dataDir, 'store.json.bak'))).toBe(true);
    expect(store.loadStore().settings.bankAccountName).toBe('当座預金');
  });

  it('restricts permissions: data dir 0700, store and backup files 0600', () => {
    store.saveStore(sample);
    store.saveStore(sample);
    const mode = (p: string) => statSync(p).mode & 0o777;
    expect(mode(dataDir)).toBe(0o700);
    expect(mode(join(dataDir, 'store.json'))).toBe(0o600);
    expect(mode(join(dataDir, 'store.json.bak'))).toBe(0o600);
  });

  it('quarantines a corrupt store file and throws instead of returning empty data', () => {
    writeFileSync(join(dataDir, 'store.json'), '{ this is not json', 'utf-8');
    expect(() => store.loadStore()).toThrow();
    const quarantined = readdirSync(dataDir).filter((name) => name.startsWith('store.corrupt-'));
    expect(quarantined.length).toBe(1);
    expect(existsSync(join(dataDir, 'store.json'))).toBe(false);
  });
});
