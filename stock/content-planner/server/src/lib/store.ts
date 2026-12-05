import { promises as fs } from "node:fs";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { storeSchema, type Store } from "@content-planner/shared";
import { seedStore } from "../seed.js";

// 実行時データの置き場所。テスト用に APP_DATA_DIR で差し替えられる。
export const dataDir =
  process.env.APP_DATA_DIR ??
  path.join(path.dirname(fileURLToPath(import.meta.url)), "../../data");
export const storePath = path.join(dataDir, "store.json");
const backupPath = path.join(dataDir, "store.json.bak");

export const emptyStore = (): Store => structuredClone(seedStore);

async function quarantineCorruptFile(): Promise<void> {
  // 壊れたファイルを store.corrupt-<日時>.json へ退避する（空データで上書きしない）
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  try {
    await fs.rename(storePath, path.join(dataDir, `store.corrupt-${stamp}.json`));
  } catch {
    // 退避できなくても、呼び出し側でエラーを投げる
  }
}

export async function loadStore(): Promise<Store> {
  if (!existsSync(storePath)) {
    // 初回起動: seed から実行時データを作る
    const initial = emptyStore();
    await saveStore(initial);
    return initial;
  }
  const raw = await fs.readFile(storePath, "utf-8");
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    await quarantineCorruptFile();
    throw new Error(
      "データファイル（store.json）が壊れています。壊れたファイルは退避しました。内容を確認してください。",
    );
  }
  const parsed = storeSchema.safeParse(parsedJson);
  if (!parsed.success) {
    await quarantineCorruptFile();
    throw new Error(
      "データファイル（store.json）の形が正しくありません。壊れたファイルは退避しました。内容を確認してください。",
    );
  }
  return parsed.data;
}

export async function saveStore(store: Store): Promise<void> {
  await fs.mkdir(dataDir, { recursive: true });
  // 直前の内容をバックアップに残す
  if (existsSync(storePath)) {
    await fs.copyFile(storePath, backupPath);
  }
  // 一時ファイルへ書いてからリネームする（原子的な保存）
  const tmpPath = path.join(dataDir, `store.json.tmp-${process.pid}`);
  await fs.writeFile(tmpPath, JSON.stringify(store, null, 2), "utf-8");
  await fs.rename(tmpPath, storePath);
}

let counter = 0;
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}
