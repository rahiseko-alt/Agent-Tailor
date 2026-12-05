import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';

// データ置き場のファイルとフォルダの権限を絞るための小さな道具。
// store やトークン、取り込んだPDFには顧客情報が入り得るので、所有者
// だけが読み書きできる権限（ファイル 0600、フォルダ 0700）で作る。
// mkdir / writeFile の mode は umask の影響を受けるため、作った後に
// chmod して確実にする。
export function ensurePrivateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {
    // 権限を変えられない環境では、そのまま進む。
  }
}

export function writePrivateFile(path: string, data: string | Uint8Array): void {
  writeFileSync(path, data, { mode: 0o600 });
  chmodPrivateFile(path);
}

export function chmodPrivateFile(path: string): void {
  try {
    chmodSync(path, 0o600);
  } catch {
    // 権限を変えられない環境では、そのまま進む。
  }
}
