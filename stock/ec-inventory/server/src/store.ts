import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { storeDataSchema, type StoreData } from "@ec-inventory/shared";
import { seedData } from "./seed.js";

const here = dirname(fileURLToPath(import.meta.url));

// 保存先は server/data/store.json。テストでは DATA_DIR で差し替えられる。
export function dataDir(): string {
  return process.env.DATA_DIR ?? join(here, "..", "data");
}

export function storePath(): string {
  return join(dataDir(), "store.json");
}

// data フォルダは権限0700、保存ファイルは権限0600に制限する。
function ensureDataDir(): string {
  const dir = dataDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {
    // 権限設定に失敗しても動作は続ける
  }
  return dir;
}

function restrictFile(path: string): void {
  try {
    chmodSync(path, 0o600);
  } catch {
    // 権限設定に失敗しても動作は続ける
  }
}

function cloneSeed(): StoreData {
  return JSON.parse(JSON.stringify(seedData)) as StoreData;
}

// 読み込み。ファイルが無ければ seed から作る。
// JSONが壊れていたら、空データを返さず壊れたファイルを退避してエラーを投げる。
export function loadStore(): StoreData {
  const path = storePath();
  if (!existsSync(path)) {
    const data = cloneSeed();
    saveStore(data);
    return data;
  }
  const raw = readFileSync(path, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const quarantine = join(dataDir(), `store.corrupt-${stamp}.json`);
    renameSync(path, quarantine);
    restrictFile(quarantine);
    throw new Error(`保存データが壊れていたため退避しました: ${quarantine}`);
  }
  const result = storeDataSchema.safeParse(parsed);
  if (!result.success) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const quarantine = join(dataDir(), `store.corrupt-${stamp}.json`);
    renameSync(path, quarantine);
    restrictFile(quarantine);
    throw new Error(`保存データの形が正しくないため退避しました: ${quarantine}`);
  }
  return result.data;
}

// 保存。一時ファイルへ書いてからリネームする原子的方式で、直前の内容を .bak に残す。
// 保存ファイルと .bak は権限0600にする。
export function saveStore(data: StoreData): void {
  ensureDataDir();
  const path = storePath();
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: "utf8", mode: 0o600 });
  restrictFile(tmp);
  if (existsSync(path)) {
    copyFileSync(path, `${path}.bak`);
    restrictFile(`${path}.bak`);
  }
  renameSync(tmp, path);
  restrictFile(path);
}
