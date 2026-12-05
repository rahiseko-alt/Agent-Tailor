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
  it("store.json が無ければ seed から作る", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tax-store-"));
    const { loadStore, storePath } = await importStore(dir);
    const store = loadStore();
    expect(store.settings.businessName).toBe("サンプル商店");
    expect(existsSync(storePath)).toBe(true);
  });

  it("壊れた JSON は空データを返さず、退避してエラーを投げる", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tax-store-"));
    writeFileSync(join(dir, "store.json"), "{broken json", "utf-8");
    const { loadStore } = await importStore(dir);
    expect(() => loadStore()).toThrow();
    const files = readdirSync(dir);
    expect(files.some((f) => f.startsWith("store.corrupt-"))).toBe(true);
    expect(files).not.toContain("store.json");
  });

  it("保存すると直前の内容が store.json.bak に残る", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tax-store-"));
    const { loadStore, saveStore } = await importStore(dir);
    const store = loadStore();
    const before = readFileSync(join(dir, "store.json"), "utf-8");
    store.settings.businessName = "変更後の商店";
    saveStore(store);
    expect(readFileSync(join(dir, "store.json.bak"), "utf-8")).toBe(before);
    const saved = JSON.parse(readFileSync(join(dir, "store.json"), "utf-8"));
    expect(saved.settings.businessName).toBe("変更後の商店");
  });
});
