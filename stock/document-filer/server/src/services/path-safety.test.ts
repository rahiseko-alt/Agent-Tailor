import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isPlainFileName, isSafeRelativePath, resolveInside, resolveRealInside, sanitizeNameComponent,
} from './path-safety.js';

describe('isSafeRelativePath', () => {
  it('accepts ordinary relative paths', () => {
    expect(isSafeRelativePath('2026-12/請求書')).toBe(true);
    expect(isSafeRelativePath('file.pdf')).toBe(true);
  });

  it('rejects paths that escape with ..', () => {
    expect(isSafeRelativePath('../outside')).toBe(false);
    expect(isSafeRelativePath('a/../../b')).toBe(false);
    expect(isSafeRelativePath('..')).toBe(false);
  });

  it('rejects absolute paths and empty segments', () => {
    expect(isSafeRelativePath('/etc/passwd')).toBe(false);
    expect(isSafeRelativePath('C:/windows')).toBe(false);
    expect(isSafeRelativePath('a//b')).toBe(false);
    expect(isSafeRelativePath('')).toBe(false);
  });
});

describe('resolveInside', () => {
  it('resolves paths inside the base directory', () => {
    expect(resolveInside('/base', 'a/b.pdf')).toBe('/base/a/b.pdf');
  });

  it('returns null for paths escaping the base directory', () => {
    expect(resolveInside('/base', '../secret')).toBeNull();
    expect(resolveInside('/base', '/etc/passwd')).toBeNull();
  });
});

describe('resolveRealInside', () => {
  it('resolves ordinary paths, including ones that do not exist yet', () => {
    const base = mkdtempSync(join(tmpdir(), 'document-filer-realpath-'));
    const resolved = resolveRealInside(base, '2026-12/請求書/a.pdf');
    expect(resolved).not.toBeNull();
    expect(resolved!.endsWith(join('2026-12', '請求書', 'a.pdf'))).toBe(true);
  });

  it('returns null when a symlink inside the base points outside', () => {
    const root = mkdtempSync(join(tmpdir(), 'document-filer-realpath-link-'));
    const base = join(root, 'base');
    const outside = join(root, 'outside');
    mkdirSync(base, { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, 'secret.pdf'), 'secret', 'utf-8');
    symlinkSync(outside, join(base, 'linkdir'), 'dir');
    // 文字列の上では base の中でも、実パスでは外を指す。
    expect(resolveRealInside(base, 'linkdir/secret.pdf')).toBeNull();
    expect(resolveRealInside(base, 'plain.pdf')).not.toBeNull();
  });

  it('returns null when the target file itself is a symlink to outside', () => {
    const root = mkdtempSync(join(tmpdir(), 'document-filer-realpath-file-'));
    const base = join(root, 'base');
    mkdirSync(base, { recursive: true });
    const outsideFile = join(root, 'outside.pdf');
    writeFileSync(outsideFile, 'secret', 'utf-8');
    symlinkSync(outsideFile, join(base, 'linked.pdf'), 'file');
    expect(resolveRealInside(base, 'linked.pdf')).toBeNull();
  });
});

describe('sanitizeNameComponent', () => {
  it('removes path separators and other unsafe characters', () => {
    expect(sanitizeNameComponent('a/b\\c:d')).toBe('abcd');
    expect(sanitizeNameComponent('株式会社テスト')).toBe('株式会社テスト');
  });
});

describe('isPlainFileName', () => {
  it('accepts plain file names only', () => {
    expect(isPlainFileName('請求書_20261203.pdf')).toBe(true);
    expect(isPlainFileName('a/b.pdf')).toBe(false);
    expect(isPlainFileName('..')).toBe(false);
    expect(isPlainFileName('.hidden')).toBe(false);
  });
});
