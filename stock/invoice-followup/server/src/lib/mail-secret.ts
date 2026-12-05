import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import {
  chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '../../data');
// The SMTP password lives only in this file: it is excluded from Git, is
// never written into store.json, and is never returned by any API. The
// password is stored encrypted (AES-256-GCM); the key sits in a separate
// file next to it. Both files are mode 0600 and excluded from Git. This
// keeps the password out of plain-text backups and casual reads, but it is
// not as strong as an OS credential manager: anyone who can read the whole
// data folder can still decrypt it.
export const mailSecretPath = join(dataDir, 'mail-secret.json');
const mailKeyPath = join(dataDir, 'mail-secret.key');

const ALGORITHM = 'aes-256-gcm';

interface EncryptedSecretFile {
  version: 2;
  iv: string;
  tag: string;
  data: string;
}

function loadOrCreateKey(): Buffer {
  if (existsSync(mailKeyPath)) {
    const key = Buffer.from(readFileSync(mailKeyPath, 'utf-8').trim(), 'base64');
    if (key.length === 32) return key;
    throw new Error('mail secret key file is invalid');
  }
  const key = randomBytes(32);
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(mailKeyPath, key.toString('base64'), { encoding: 'utf-8', mode: 0o600 });
  // writeFileSync's mode only applies when the file is created; enforce it.
  chmodSync(mailKeyPath, 0o600);
  return key;
}

function encryptPassword(password: string): EncryptedSecretFile {
  const key = loadOrCreateKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const data = Buffer.concat([cipher.update(password, 'utf-8'), cipher.final()]);
  return {
    version: 2,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

function decryptPassword(file: EncryptedSecretFile): string | null {
  try {
    if (!existsSync(mailKeyPath)) return null;
    const key = Buffer.from(readFileSync(mailKeyPath, 'utf-8').trim(), 'base64');
    if (key.length !== 32) return null;
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(file.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(file.tag, 'base64'));
    const plain = Buffer.concat([decipher.update(Buffer.from(file.data, 'base64')), decipher.final()]);
    return plain.toString('utf-8');
  } catch {
    return null;
  }
}

function isEncryptedFile(value: unknown): value is EncryptedSecretFile {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return obj.version === 2
    && typeof obj.iv === 'string' && typeof obj.tag === 'string' && typeof obj.data === 'string';
}

export function loadMailPassword(): string | null {
  if (!existsSync(mailSecretPath)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(mailSecretPath, 'utf-8'));
  } catch (err) {
    console.error('[mail-secret] failed to read mail secret file:', err);
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  // Legacy format: { password: "..." } in plain text. Migrate it to the
  // encrypted format on read so the plain text does not stay on disk.
  const legacy = (parsed as { password?: unknown }).password;
  if (typeof legacy === 'string') {
    if (legacy.length === 0) return null;
    try {
      saveMailPassword(legacy);
    } catch (err) {
      console.error('[mail-secret] failed to migrate mail secret to encrypted form:', err);
    }
    return legacy;
  }
  if (isEncryptedFile(parsed)) {
    const password = decryptPassword(parsed);
    return password && password.length > 0 ? password : null;
  }
  return null;
}

export function saveMailPassword(password: string): void {
  mkdirSync(dataDir, { recursive: true });
  const encrypted = encryptPassword(password);
  writeFileSync(mailSecretPath, JSON.stringify(encrypted), { encoding: 'utf-8', mode: 0o600 });
  // writeFileSync's mode only applies when the file is created; enforce it.
  chmodSync(mailSecretPath, 0o600);
}

export function clearMailPassword(): void {
  if (existsSync(mailSecretPath)) rmSync(mailSecretPath);
  if (existsSync(mailKeyPath)) rmSync(mailKeyPath);
}
