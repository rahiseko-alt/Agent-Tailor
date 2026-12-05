import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

async function importStore(dir: string) {
  process.env.APP_DATA_DIR = dir;
  vi.resetModules();
  return import("./store.js");
}

describe("store の安全化", () => {
  it("store.json が無ければ seed（初期データ）から作る", async () => {
    const dir = mkdtempSync(join(tmpdir(), "content-store-"));
    const { loadStore, storePath } = await importStore(dir);
    const store = await loadStore();
    expect(store.drafts).toEqual([]);
    expect(store.profile.businessName).toBe("");
    expect(existsSync(storePath)).toBe(true);
  });

  it("壊れた JSON は空データを返さず、退避してエラーを投げる", async () => {
    const dir = mkdtempSync(join(tmpdir(), "content-store-"));
    writeFileSync(join(dir, "store.json"), "{broken json", "utf-8");
    const { loadStore } = await importStore(dir);
    await expect(loadStore()).rejects.toThrow();
    const files = readdirSync(dir);
    expect(files.some((f) => f.startsWith("store.corrupt-"))).toBe(true);
    expect(files).not.toContain("store.json");
  });

  it("保存すると直前の内容が store.json.bak に残る", async () => {
    const dir = mkdtempSync(join(tmpdir(), "content-store-"));
    const { loadStore, saveStore } = await importStore(dir);
    const store = await loadStore();
    const before = readFileSync(join(dir, "store.json"), "utf-8");
    store.profile.businessName = "変更後のデザイン室";
    await saveStore(store);
    expect(readFileSync(join(dir, "store.json.bak"), "utf-8")).toBe(before);
    const saved = JSON.parse(readFileSync(join(dir, "store.json"), "utf-8"));
    expect(saved.profile.businessName).toBe("変更後のデザイン室");
  });
});
