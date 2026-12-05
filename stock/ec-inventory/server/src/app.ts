import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  mallSettingSchema,
  type MallSetting,
  type Product,
  type StockHistoryEntry,
} from "@ec-inventory/shared";
import { loadStore, saveStore } from "./store.js";
import { corsMiddleware, hostCheck, rateLimit, tokenAuth } from "./security.js";
import { computeWarnings } from "./services/warnings.js";
import { buildMallCsv } from "./services/csv.js";
import { mallStock } from "./services/allocation.js";
import { mallPrice } from "./services/pricing.js";

const here = dirname(fileURLToPath(import.meta.url));

function asyncHandler(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

function badRequest(res: Response, message: string): void {
  res.status(400).json({ error: { code: "VALIDATION", message } });
}

const productCreateSchema = z.object({
  name: z.string().min(1),
  sku: z.string().min(1),
  stock: z.number().int().min(0),
  basePrice: z.number().int().min(0).nullable(),
  lowStockThreshold: z.number().int().min(0).default(5),
});

const productUpdateSchema = z.object({
  name: z.string().min(1),
  sku: z.string().min(1),
  basePrice: z.number().int().min(0).nullable(),
  lowStockThreshold: z.number().int().min(0),
});

const stockAdjustSchema = z.object({
  delta: z.number().int().optional(),
  setTo: z.number().int().min(0).optional(),
  reason: z.string().default(""),
});

const mallInputSchema = mallSettingSchema.omit({ id: true });

export function createApp(): express.Express {
  const app = express();
  app.use(corsMiddleware);
  app.use(express.json({ limit: "1mb" }));
  app.use(hostCheck);
  app.use("/api", rateLimit);
  app.use("/api", tokenAuth);

  app.get("/api/health", (_req, res) => {
    res.json({ data: { ok: true } });
  });

  // ---- 商品台帳 ----
  app.get("/api/products", (_req, res) => {
    res.json({ data: loadStore().products });
  });

  app.post(
    "/api/products",
    asyncHandler(async (req, res) => {
      const parsed = productCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        badRequest(res, "入力が正しくありません");
        return;
      }
      const data = loadStore();
      if (data.products.some((p) => p.sku === parsed.data.sku)) {
        res.status(409).json({ error: { code: "DUPLICATE_SKU", message: "同じSKUの商品が既にあります" } });
        return;
      }
      const product: Product = { id: randomUUID(), ...parsed.data };
      data.products.push(product);
      const entry: StockHistoryEntry = {
        id: randomUUID(),
        productId: product.id,
        sku: product.sku,
        name: product.name,
        delta: product.stock,
        before: 0,
        after: product.stock,
        reason: "初回登録",
        at: new Date().toISOString(),
      };
      data.history.push(entry);
      saveStore(data);
      res.status(201).json({ data: product });
    }),
  );

  app.put(
    "/api/products/:id",
    asyncHandler(async (req, res) => {
      const parsed = productUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        badRequest(res, "入力が正しくありません");
        return;
      }
      const data = loadStore();
      const product = data.products.find((p) => p.id === req.params.id);
      if (!product) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "商品が見つかりません" } });
        return;
      }
      if (data.products.some((p) => p.id !== product.id && p.sku === parsed.data.sku)) {
        res.status(409).json({ error: { code: "DUPLICATE_SKU", message: "同じSKUの商品が既にあります" } });
        return;
      }
      Object.assign(product, parsed.data);
      saveStore(data);
      res.json({ data: product });
    }),
  );

  app.delete(
    "/api/products/:id",
    asyncHandler(async (req, res) => {
      const data = loadStore();
      const idx = data.products.findIndex((p) => p.id === req.params.id);
      if (idx < 0) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "商品が見つかりません" } });
        return;
      }
      data.products.splice(idx, 1);
      saveStore(data);
      res.json({ data: { deleted: true } });
    }),
  );

  // 在庫の増減は必ずここを通し、履歴に残す。
  app.post(
    "/api/products/:id/stock",
    asyncHandler(async (req, res) => {
      const parsed = stockAdjustSchema.safeParse(req.body);
      if (!parsed.success || (parsed.data.delta === undefined && parsed.data.setTo === undefined)) {
        badRequest(res, "増減数か変更後の在庫数を指定してください");
        return;
      }
      const data = loadStore();
      const product = data.products.find((p) => p.id === req.params.id);
      if (!product) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "商品が見つかりません" } });
        return;
      }
      const before = product.stock;
      const after = parsed.data.setTo !== undefined ? parsed.data.setTo : before + (parsed.data.delta ?? 0);
      if (after < 0) {
        badRequest(res, "在庫がマイナスになります");
        return;
      }
      product.stock = after;
      const entry: StockHistoryEntry = {
        id: randomUUID(),
        productId: product.id,
        sku: product.sku,
        name: product.name,
        delta: after - before,
        before,
        after,
        reason: parsed.data.reason,
        at: new Date().toISOString(),
      };
      data.history.push(entry);
      saveStore(data);
      res.json({ data: { product, entry } });
    }),
  );

  // ---- モール設定 ----
  app.get("/api/malls", (_req, res) => {
    res.json({ data: loadStore().malls });
  });

  app.post(
    "/api/malls",
    asyncHandler(async (req, res) => {
      const parsed = mallInputSchema.safeParse(req.body);
      if (!parsed.success) {
        badRequest(res, "入力が正しくありません");
        return;
      }
      const data = loadStore();
      const mall: MallSetting = { id: randomUUID(), ...parsed.data };
      data.malls.push(mall);
      saveStore(data);
      res.status(201).json({ data: mall });
    }),
  );

  app.put(
    "/api/malls/:id",
    asyncHandler(async (req, res) => {
      const parsed = mallInputSchema.safeParse(req.body);
      if (!parsed.success) {
        badRequest(res, "入力が正しくありません");
        return;
      }
      const data = loadStore();
      const mall = data.malls.find((m) => m.id === req.params.id);
      if (!mall) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "モール設定が見つかりません" } });
        return;
      }
      Object.assign(mall, parsed.data);
      saveStore(data);
      res.json({ data: mall });
    }),
  );

  app.delete(
    "/api/malls/:id",
    asyncHandler(async (req, res) => {
      const data = loadStore();
      const idx = data.malls.findIndex((m) => m.id === req.params.id);
      if (idx < 0) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "モール設定が見つかりません" } });
        return;
      }
      data.malls.splice(idx, 1);
      saveStore(data);
      res.json({ data: { deleted: true } });
    }),
  );

  // ---- 警告・履歴・換算プレビュー・CSV出力 ----
  app.get("/api/warnings", (_req, res) => {
    res.json({ data: computeWarnings(loadStore()) });
  });

  app.get("/api/history", (_req, res) => {
    const history = [...loadStore().history].reverse();
    res.json({ data: history });
  });

  app.get(
    "/api/preview/:mallId",
    asyncHandler(async (req, res) => {
      const data = loadStore();
      const mall = data.malls.find((m) => m.id === req.params.mallId);
      if (!mall) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "モール設定が見つかりません" } });
        return;
      }
      const rows = data.products.map((p) => ({
        productId: p.id,
        sku: p.sku,
        name: p.name,
        stock: mallStock(p, mall),
        price: mallPrice(p.basePrice, mall),
      }));
      res.json({ data: { mall, rows } });
    }),
  );

  app.get(
    "/api/export/:mallId",
    asyncHandler(async (req, res) => {
      const data = loadStore();
      const mall = data.malls.find((m) => m.id === req.params.mallId);
      if (!mall) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "モール設定が見つかりません" } });
        return;
      }
      const csv = buildMallCsv(data.products, mall);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${mall.id}.csv"`);
      res.send("﻿" + csv);
    }),
  );

  // ---- 画面（ビルド済みダッシュボード）の配信 ----
  const dashboardDist = join(here, "..", "..", "dashboard", "dist");
  if (existsSync(dashboardDist)) {
    app.use(express.static(dashboardDist));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api")) {
        next();
        return;
      }
      res.sendFile(join(dashboardDist, "index.html"));
    });
  }

  // エラーは内部の詳細を返さない。
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    if (!res.headersSent) {
      res.status(500).json({ error: { code: "INTERNAL", message: "サーバーで問題が起きました" } });
    }
  });

  return app;
}
