import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { DefaultSettings } from '@schedule-tailor/shared';
import type { StoreData } from './store.js';

function fixture(): StoreData {
  return {
    bookings: [],
    settings: { ...DefaultSettings, updatedAt: '2026-12-01T00:00:00.000Z' },
    slots: [],
  };
}

let dataDir: string;
let store: typeof import('./store.js');

beforeAll(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'schedule-store-'));
  dataDir = path.join(root, 'data');
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.writeFile(path.join(root, 'src', 'seed.json'), JSON.stringify(fixture()), 'utf-8');
  process.env.APP_DATA_DIR = dataDir;
  store = await import('./store.js');
});

describe('store', () => {
  it('初回は seed から store.json を作る', async () => {
    const loaded = await store.loadStore();
    expect(loaded.settings.businessName).toBe(DefaultSettings.businessName);
    const raw = await fs.readFile(path.join(dataDir, 'store.json'), 'utf-8');
    expect(JSON.parse(raw).settings.businessName).toBe(DefaultSettings.businessName);
  });

  it('保存は原子的に行い、直前の内容を .bak に残す', async () => {
    const next = fixture();
    next.settings = { ...next.settings, businessName: '見本相談室' };
    await store.saveStore(next);
    const backup = JSON.parse(await fs.readFile(path.join(dataDir, 'store.json.bak'), 'utf-8')) as StoreData;
    expect(backup.settings.businessName).toBe(DefaultSettings.businessName);
    const loaded = await store.loadStore();
    expect(loaded.settings.businessName).toBe('見本相談室');
  });

  it('壊れた store.json は空で返さず、退避してエラーを投げる', async () => {
    await fs.writeFile(path.join(dataDir, 'store.json'), '{broken json', 'utf-8');
    await expect(store.loadStore()).rejects.toThrow();
    const files = await fs.readdir(dataDir);
    expect(files.some((name) => name.startsWith('store.corrupt-'))).toBe(true);
  });
});
