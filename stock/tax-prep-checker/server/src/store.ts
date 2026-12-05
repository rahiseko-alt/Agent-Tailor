import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { storeSchema, type Store } from "@tax-prep-checker/shared";
import { seedStore } from "./seed.js";

// 実行時データの置き場所。テスト用に APP_DATA_DIR で差し替えられる。
export const dataDir =
  process.env.APP_DATA_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "data");
export const storePath = join(dataDir, "store.json");
const backupPath = join(dataDir, "store.json.bak");

export function loadStore(): Store {
  if (!existsSync(storePath)) {
    // 初回起動: seed から実行時データを作る
    const initial = structuredClone(seedStore);
    saveStore(initial);
    return initial;
  }
  const raw = readFileSync(storePath, "utf-8");
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    quarantineCorruptFile();
    throw new Error(
      "データファイル（store.json）が壊れています。壊れたファイルは退避しました。内容を確認してください。",
    );
  }
  const parsed = storeSchema.safeParse(parsedJson);
  if (!parsed.success) {
    quarantineCorruptFile();
    throw new Error(
      "データファイル（store.json）の形が正しくありません。壊れたファイルは退避しました。内容を確認してください。",
    );
  }
  return parsed.data;
}

// 壊れたファイルを store.corrupt-<日時>.json へ退避する（空データで上書きしない）
function quarantineCorruptFile(): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = join(dataDir, `store.corrupt-${stamp}.json`);
  try {
    renameSync(storePath, dest);
  } catch {
    // 退避できなくても、呼び出し側でエラーを投げる
  }
}

export function saveStore(store: Store): void {
  mkdirSync(dataDir, { recursive: true });
  // 直前の内容をバックアップに残す
  if (existsSync(storePath)) {
    copyFileSync(storePath, backupPath);
  }
  // 一時ファイルへ書いてからリネームする（原子的な保存）
  const tmpPath = join(dataDir, `store.json.tmp-${process.pid}`);
  writeFileSync(tmpPath, JSON.stringify(store, null, 2), "utf-8");
  renameSync(tmpPath, storePath);
}
