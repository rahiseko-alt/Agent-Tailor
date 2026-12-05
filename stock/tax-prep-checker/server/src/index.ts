import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import {
  certificateInputSchema,
  salesRecordInputSchema,
  summarize,
  updateCertificateSchema,
  updateItemStatusSchema,
  updateSalesRecordSchema,
  updateSettingsSchema,
  type Store,
} from "@tax-prep-checker/shared";
import { dataDir, loadStore, saveStore } from "./store.js";
import {
  corsOptions,
  hostGuard,
  rateLimit,
  requireAppToken,
  resolveAppToken,
} from "./security.js";

const PORT = Number(process.env.PORT ?? 4004);
const app = express();
const appToken = resolveAppToken(dataDir);
app.use(hostGuard);
app.use(cors(corsOptions));
app.use(express.json());
app.use("/api", rateLimit());
app.use("/api", requireAppToken(appToken));

app.get("/api/health", (_req, res) => {
  res.json({ data: { ok: true } });
});

let store: Store = loadStore();
const persist = () => saveStore(store);

function todayString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function fail(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ error: { code, message, details: null } });
}

app.get("/api/store", (_req, res) => {
  res.json({ data: store });
});

app.get("/api/summary", (_req, res) => {
  res.json({ data: summarize(store, todayString()) });
});

app.patch("/api/checklist/:id", (req, res) => {
  const parsed = updateItemStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, "VALIDATION_ERROR", "状態の指定が正しくありません");
  }
  const item = store.checklist.find((i) => i.id === req.params.id);
  if (!item) return fail(res, 404, "NOT_FOUND", "項目が見つかりません");
  item.status = parsed.data.status;
  persist();
  res.json({ data: item });
});

app.post("/api/certificates", (req, res) => {
  const parsed = certificateInputSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, "VALIDATION_ERROR", "証明書の入力が正しくありません");
  }
  const cert = { id: randomUUID(), ...parsed.data };
  store.certificates.push(cert);
  persist();
  res.status(201).json({ data: cert });
});

app.patch("/api/certificates/:id", (req, res) => {
  const parsed = updateCertificateSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, "VALIDATION_ERROR", "証明書の入力が正しくありません");
  }
  const cert = store.certificates.find((c) => c.id === req.params.id);
  if (!cert) return fail(res, 404, "NOT_FOUND", "証明書が見つかりません");
  Object.assign(cert, parsed.data);
  persist();
  res.json({ data: cert });
});

app.delete("/api/certificates/:id", (req, res) => {
  const before = store.certificates.length;
  store.certificates = store.certificates.filter((c) => c.id !== req.params.id);
  if (store.certificates.length === before) {
    return fail(res, 404, "NOT_FOUND", "証明書が見つかりません");
  }
  persist();
  res.json({ data: { id: req.params.id } });
});

app.post("/api/sales-records", (req, res) => {
  const parsed = salesRecordInputSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, "VALIDATION_ERROR", "売上記録の入力が正しくありません");
  }
  const record = { id: randomUUID(), ...parsed.data };
  store.salesRecords.push(record);
  persist();
  res.status(201).json({ data: record });
});

app.patch("/api/sales-records/:id", (req, res) => {
  const parsed = updateSalesRecordSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, "VALIDATION_ERROR", "売上記録の入力が正しくありません");
  }
  const record = store.salesRecords.find((r) => r.id === req.params.id);
  if (!record) return fail(res, 404, "NOT_FOUND", "売上記録が見つかりません");
  Object.assign(record, parsed.data);
  persist();
  res.json({ data: record });
});

app.delete("/api/sales-records/:id", (req, res) => {
  const before = store.salesRecords.length;
  store.salesRecords = store.salesRecords.filter((r) => r.id !== req.params.id);
  if (store.salesRecords.length === before) {
    return fail(res, 404, "NOT_FOUND", "売上記録が見つかりません");
  }
  persist();
  res.json({ data: { id: req.params.id } });
});

app.put("/api/settings", (req, res) => {
  const parsed = updateSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, "VALIDATION_ERROR", "設定の入力が正しくありません");
  }
  store.settings = { ...store.settings, ...parsed.data };
  persist();
  res.json({ data: store.settings });
});

// 画面（dashboard のビルド成果物）を配信する
const dashboardDist = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "dashboard",
  "dist",
);
if (existsSync(dashboardDist)) {
  app.use(express.static(dashboardDist));
  app.get("*", (_req, res) => {
    res.sendFile(join(dashboardDist, "index.html"));
  });
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  fail(res, 500, "INTERNAL_ERROR", "サーバーでエラーが発生しました");
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`tax-prep-checker server: http://127.0.0.1:${PORT}`);
  console.log(`ログイン用トークン: ${appToken}`);
});
