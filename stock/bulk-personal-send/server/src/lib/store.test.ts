import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Point the store at a temporary directory before importing it, so the tests
// never touch the real runtime data.
const dir = mkdtempSync(join(tmpdir(), 'bulk-personal-send-store-'));
process.env.BULK_PERSONAL_SEND_DATA_DIR = dir;

const { loadStore, saveStore, storePath } = await import('./store.js');

const sample = {
  recipients: [{
    id: 'r1', name: '青木 さくら', destination: 'aoki@example.com',
    fileName: 'a.pdf', fields: { '金額': '52,000円' }, confirmed: false,
  }],
  files: ['a.pdf'],
  template: { subject: '件名 {{名前}}', body: '本文' },
};

describe('store safety', () => {
  it('starts empty when neither store nor seed exists', () => {
    expect(loadStore()).toEqual({
      recipients: [], files: [], template: { subject: '', body: '' },
    });
  });

  it('round-trips saved data', () => {
    saveStore(sample);
    expect(loadStore()).toEqual(sample);
  });

  it('keeps the previous content in store.json.bak on save', () => {
    saveStore({ ...sample, files: ['a.pdf', 'b.pdf'] });
    expect(existsSync(`${storePath}.bak`)).toBe(true);
    const bak = JSON.parse(readFileSync(`${storePath}.bak`, 'utf-8'));
    expect(bak.files).toEqual(['a.pdf']);
  });

  it('restricts the data directory to 0700 and store files to 0600', () => {
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(storePath).mode & 0o777).toBe(0o600);
    expect(statSync(`${storePath}.bak`).mode & 0o777).toBe(0o600);
  });

  it('quarantines a corrupt store and throws instead of returning empty data', () => {
    writeFileSync(storePath, '{ this is not json', 'utf-8');
    expect(() => loadStore()).toThrow();
    expect(existsSync(storePath)).toBe(false);
    const quarantined = readdirSync(dir).filter((f) => f.startsWith('store.corrupt-'));
    expect(quarantined.length).toBe(1);
    expect(statSync(join(dir, quarantined[0])).mode & 0o777).toBe(0o600);
  });
});
