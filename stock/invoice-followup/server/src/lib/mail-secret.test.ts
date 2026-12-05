import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  existsSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clearMailPassword, loadMailPassword, mailSecretPath, saveMailPassword } from './mail-secret.js';
import { saveSettings } from './store.js';
import { loadFullSmtpSettings } from '../routes/settings.js';

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '../../data');
const keyPath = join(dataDir, 'mail-secret.key');
const storePath = join(dataDir, 'store.json');

// These tests use the real data folder (the module keeps its files there),
// so whatever is currently saved is backed up and restored afterwards.
const backups = new Map<string, string>();
function backup(path: string): void {
  if (existsSync(path)) backups.set(path, readFileSync(path, 'utf-8'));
}
function restore(path: string): void {
  const saved = backups.get(path);
  if (saved !== undefined) writeFileSync(path, saved, 'utf-8');
  else if (existsSync(path)) rmSync(path);
}

beforeAll(() => {
  backup(mailSecretPath);
  backup(keyPath);
  backup(storePath);
  clearMailPassword();
});

afterAll(() => {
  restore(mailSecretPath);
  restore(keyPath);
  restore(storePath);
});

describe('mail secret storage', () => {
  it('stores the password encrypted, never in plain text', () => {
    const password = 'test-password-9f8e7d6c';
    saveMailPassword(password);
    const raw = readFileSync(mailSecretPath, 'utf-8');
    expect(raw).not.toContain(password);
    const parsed = JSON.parse(raw) as { version?: unknown; password?: unknown };
    expect(parsed.version).toBe(2);
    expect(parsed.password).toBeUndefined();
    expect(existsSync(keyPath)).toBe(true);
  });

  it('decrypts the saved password back for use as SMTP settings', () => {
    const password = 'round-trip-password-1234';
    saveMailPassword(password);
    expect(loadMailPassword()).toBe(password);
    saveSettings({
      host: 'smtp.example.com', port: 587, user: 'user@example.com',
      fromName: '差出人', fromAddress: 'user@example.com',
    });
    const full = loadFullSmtpSettings();
    expect(full?.password).toBe(password);
    expect(full?.host).toBe('smtp.example.com');
  });

  it('migrates a legacy plain-text secret file to the encrypted format on read', () => {
    clearMailPassword();
    writeFileSync(mailSecretPath, JSON.stringify({ password: 'legacy-plain-password' }), 'utf-8');
    expect(loadMailPassword()).toBe('legacy-plain-password');
    const raw = readFileSync(mailSecretPath, 'utf-8');
    expect(raw).not.toContain('legacy-plain-password');
    expect((JSON.parse(raw) as { version?: unknown }).version).toBe(2);
    expect(loadMailPassword()).toBe('legacy-plain-password');
  });

  it('returns null after the secret is cleared', () => {
    saveMailPassword('to-be-cleared');
    clearMailPassword();
    expect(loadMailPassword()).toBeNull();
    expect(existsSync(mailSecretPath)).toBe(false);
  });
});
