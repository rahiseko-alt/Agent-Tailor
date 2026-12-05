import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import cors from "cors";
import type { NextFunction, Request, Response } from "express";
import { dataDir } from "./store.js";

let cachedToken: string | null = null;

function restrictFile(path: string): void {
  try {
    chmodSync(path, 0o600);
  } catch {
    // 権限設定に失敗しても動作は続ける
  }
}

// APIトークン。環境変数 APP_TOKEN があればそれを優先し、
// 無ければ server/data/.token（Git管理外）へ自動生成して権限0600で保存する。
// data フォルダ自体も権限0700に制限する。
export function getToken(): string {
  if (process.env.APP_TOKEN) return process.env.APP_TOKEN;
  if (cachedToken) return cachedToken;
  const dir = dataDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {
    // 権限設定に失敗しても動作は続ける
  }
  const path = join(dir, ".token");
  if (existsSync(path)) {
    restrictFile(path);
    cachedToken = readFileSync(path, "utf8").trim();
    return cachedToken;
  }
  const token = randomBytes(24).toString("hex");
  writeFileSync(path, token, { encoding: "utf8", mode: 0o600 });
  restrictFile(path);
  cachedToken = token;
  return token;
}

// トークンの比較は定時間比較（timingSafeEqual）で行う。
function tokenMatches(provided: string | undefined): boolean {
  if (!provided) return false;
  const expected = Buffer.from(getToken(), "utf8");
  const actual = Buffer.from(provided, "utf8");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function hostNameOf(req: Request): string {
  const host = req.headers.host ?? "";
  return host.replace(/:\d+$/, "").toLowerCase();
}

// Hostヘッダーがローカル以外なら403（DNSリバインディング対策）。
export function hostCheck(req: Request, res: Response, next: NextFunction): void {
  if (!LOCAL_HOSTS.has(hostNameOf(req))) {
    res.status(403).json({ error: { code: "FORBIDDEN_HOST", message: "このホストからは接続できません" } });
    return;
  }
  next();
}

// CORSは localhost / 127.0.0.1 のオリジンだけ許可する。
export const corsMiddleware = cors({
  origin(origin, callback) {
    if (!origin) {
      callback(null, true);
      return;
    }
    try {
      const url = new URL(origin);
      const host = url.hostname.toLowerCase();
      if (LOCAL_HOSTS.has(host)) {
        callback(null, true);
        return;
      }
    } catch {
      // 解釈できないオリジンは落とす
    }
    callback(new Error("CORS: 許可されていないオリジンです"));
  },
});

// 簡易レート制限（同一IP・1分300回まで、メモリ上の実装）。
// 保持するIPの記録は、期限切れを定期的に捨て、件数にも上限を設けて増え続けないようにする。
const hits = new Map<string, number[]>();
const MAX_TRACKED_IPS = 5000;
let lastSweep = Date.now();

function sweepHits(now: number): void {
  const windowStart = now - 60_000;
  for (const [key, list] of hits) {
    const kept = list.filter((t) => t > windowStart);
    if (kept.length === 0) {
      hits.delete(key);
    } else {
      hits.set(key, kept);
    }
  }
  lastSweep = now;
}

export function rateLimit(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  if (now - lastSweep > 60_000) {
    sweepHits(now);
  }
  const windowStart = now - 60_000;
  const key = req.ip ?? "unknown";
  const list = (hits.get(key) ?? []).filter((t) => t > windowStart);
  list.push(now);
  hits.set(key, list);
  if (hits.size > MAX_TRACKED_IPS) {
    // 古い記録から捨てて、保持件数に上限を設ける
    for (const oldest of hits.keys()) {
      if (hits.size <= MAX_TRACKED_IPS) break;
      if (oldest !== key) hits.delete(oldest);
    }
  }
  if (list.length > 300) {
    res.status(429).json({ error: { code: "RATE_LIMITED", message: "リクエストが多すぎます。少し待ってから再試行してください" } });
    return;
  }
  next();
}

// トークン認証。/api 配下は x-app-token ヘッダーが一致しないと401。
// URLのクエリパラメータでのトークン受け渡しは、履歴やログに残るため受け付けない。
// ヘルスチェックだけ免除する。
export function tokenAuth(req: Request, res: Response, next: NextFunction): void {
  if (req.path === "/health") {
    next();
    return;
  }
  const header = req.headers["x-app-token"];
  if (!tokenMatches(typeof header === "string" ? header : undefined)) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "トークンが必要です" } });
    return;
  }
  next();
}
