import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';

// ファイル名やフォルダ名に使えない文字を取り除く。
// パスの区切り文字が混ざると、意図しない場所を指すので必ずここを通す。
export function sanitizeNameComponent(value: string): string {
  return value
    .replaceAll(/[\\/:*?"<>|]/g, '')
    .replaceAll(/[\u0000-\u001f\u007f]/g, '')
    .trim();
}

// 基準フォルダからの相対パスとして安全かどうかを確かめる。
// 絶対パス、.. による外への移動、空の階層は受け付けない。
export function isSafeRelativePath(value: string): boolean {
  if (!value) return false;
  if (value.startsWith('/') || value.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(value)) return false;
  const parts = value.split('/');
  return parts.every((part) => part !== '' && part !== '.' && part !== '..');
}

// base の中にあるパスに解決できることを確かめてから絶対パスを返す。
// base の外を指す場合は null（呼び出し側はエラーにする）。
export function resolveInside(base: string, relative: string): string | null {
  if (!isSafeRelativePath(relative)) return null;
  const baseResolved = resolve(base);
  const target = resolve(baseResolved, relative);
  if (target !== baseResolved && !target.startsWith(baseResolved + sep)) return null;
  return target;
}

// シンボリックリンクを解決した実際のパスを返す。対象がまだ存在しない
// 場合は、存在する一番近い親フォルダを解決して、残りの階層を付け直す。
// 文字列だけの検査ではリンク経由の外向き参照を見抜けないため、ファイル
// 操作の前には必ずこちらで確かめる。
export function realpathOf(path: string): string {
  const absolute = resolve(path);
  let current = absolute;
  const rest: string[] = [];
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) break;
    rest.unshift(basename(current));
    current = parent;
  }
  let real: string;
  try {
    real = realpathSync(current);
  } catch {
    real = current;
  }
  return rest.length > 0 ? join(real, ...rest) : real;
}

// base の中にあることを、シンボリックリンク解決後の実パスで確かめてから
// 実パスを返す。リンク経由で base の外を指す場合は null（呼び出し側は
// エラーにする）。
export function resolveRealInside(base: string, relative: string): string | null {
  if (!isSafeRelativePath(relative)) return null;
  const baseReal = realpathOf(base);
  const targetReal = realpathOf(join(baseReal, relative));
  if (targetReal !== baseReal && !targetReal.startsWith(baseReal + sep)) return null;
  return targetReal;
}

// 受け取りフォルダ直下のファイル名として安全か（階層を含まないこと）。
export function isPlainFileName(value: string): boolean {
  return (
    value.length > 0
    && !value.includes('/')
    && !value.includes('\\')
    && value !== '.'
    && value !== '..'
    && !value.startsWith('.')
  );
}
