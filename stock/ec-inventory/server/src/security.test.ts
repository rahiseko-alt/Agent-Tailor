import { mkdtempSync } from "node:fs";
import { request as httpRequest } from "node:http";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

let server: Server;
let base: string;
let port: number;

beforeAll(async () => {
  process.env.APP_TOKEN = "test-token";
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "ec-inventory-api-"));
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  port = typeof address === "object" && address ? address.port : 0;
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("APIトークン認証", () => {
  it("ヘルスチェックはトークンなしで開く", async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
  });
  it("トークンが無いと401", async () => {
    const res = await fetch(`${base}/api/products`);
    expect(res.status).toBe(401);
  });
  it("誤ったトークンは401", async () => {
    const res = await fetch(`${base}/api/products`, { headers: { "x-app-token": "wrong" } });
    expect(res.status).toBe(401);
  });
  it("正しいトークンで200", async () => {
    const res = await fetch(`${base}/api/products`, { headers: { "x-app-token": "test-token" } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[] };
    expect(Array.isArray(body.data)).toBe(true);
  });
  it("token クエリでは開けない（URLでの受け渡しは廃止）", async () => {
    const res = await fetch(`${base}/api/products?token=test-token`);
    expect(res.status).toBe(401);
    const mallsRes = await fetch(`${base}/api/malls`, { headers: { "x-app-token": "test-token" } });
    const malls = (await mallsRes.json()) as { data: { id: string }[] };
    const csvRes = await fetch(`${base}/api/export/${malls.data[0].id}?token=test-token`);
    expect(csvRes.status).toBe(401);
  });
  it("CSVダウンロードはヘッダーのトークンで開く", async () => {
    const mallsRes = await fetch(`${base}/api/malls`, { headers: { "x-app-token": "test-token" } });
    const malls = (await mallsRes.json()) as { data: { id: string }[] };
    const res = await fetch(`${base}/api/export/${malls.data[0].id}`, { headers: { "x-app-token": "test-token" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
  });
  it("ローカル以外のHostは403", async () => {
    const status = await new Promise<number>((resolve, reject) => {
      const req = httpRequest(
        { host: "127.0.0.1", port, path: "/api/products", headers: { host: "evil.example.com", "x-app-token": "test-token" } },
        (res) => resolve(res.statusCode ?? 0),
      );
      req.on("error", reject);
      req.end();
    });
    expect(status).toBe(403);
  });
});
