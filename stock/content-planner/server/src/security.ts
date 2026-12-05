import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CorsOptions } from "cors";
import type { NextFunction, Request, Response } from "express";

/**
 * ローカル専用の安全対策。
 * - 待受は 127.0.0.1 のみ（index.ts 側で指定）
 * - CORS は localhost / 127.0.0.1 のオリジンだけ許可
 * - /api はトークン認証（x-app-token ヘッダー）。ヘルスチェックだけ免除
 * - Host ヘッダーが localhost / 127.0.0.1 以外なら 403
 * - /api へ簡易レート制限（同一IPから1分300回まで）
 */

export function resolveAppToken(dataDir: string): string {
  const fromEnv = process.env.APP_TOKEN;
  if (fromEnv) return fromEnv;
  mkdirSync(dataDir, { recursive: true });
  const tokenPath = join(dataDir, ".token");
  if (existsSync(tokenPath)) {
    const saved = readFileSync(tokenPath, "utf-8").trim();
    if (saved) return saved;
  }
  const token = randomBytes(24).toString("hex");
  writeFileSync(tokenPath, token, { encoding: "utf-8", mode: 0o600 });
  return token;
}

const ALLOWED_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export function hostGuard(req: Request, res: Response, next: NextFunction): void {
  const host = req.headers.host;
  if (host) {
    const name = host.startsWith("[")
      ? host.slice(1, host.indexOf("]"))
      : (host.split(":")[0] ?? "");
    if (!ALLOWED_HOSTS.has(name.toLowerCase())) {
      res.status(403).json({
        error: { code: "FORBIDDEN_HOST", message: "許可されていない接続元です", details: null },
      });
      return;
    }
  }
  next();
}

export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // ブラウザ以外（同一オリジン・curl等）の Origin 無しは許可する
    if (!origin) {
      callback(null, true);
      return;
    }
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      callback(null, true);
      return;
    }
    callback(null, false);
  },
};

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

// /api 配下のトークン認証。ヘルスチェック（/health）だけは免除する。
export function requireAppToken(token: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.path === "/health") {
      next();
      return;
    }
    const provided = req.headers["x-app-token"];
    if (typeof provided === "string" && safeEqual(provided, token)) {
      next();
      return;
    }
    res.status(401).json({
      error: { code: "UNAUTHORIZED", message: "トークンが必要です", details: null },
    });
  };
}

// 同一IPから1分300回までの簡易レート制限（メモリ上の実装）
export function rateLimit(max = 300, windowMs = 60_000) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const ip = req.ip ?? "unknown";
    const list = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
    list.push(now);
    hits.set(ip, list);
    if (list.length > max) {
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "リクエストが多すぎます。少し待ってから再試行してください",
          details: null,
        },
      });
      return;
    }
    next();
  };
}
