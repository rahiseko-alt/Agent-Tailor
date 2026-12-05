import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import type { CorsOptions } from 'cors';
import { dataDir } from './paths.js';
import { chmodPrivateFile, ensurePrivateDir, writePrivateFile } from './file-perms.js';

// アプリトークンで /api を守る。優先順位は、環境変数 APP_TOKEN（テストや
// 運用で使う）、次に server/data/.token（初回起動時に自動生成し、
// Git には入れない）。
const tokenPath = join(dataDir, '.token');
let cachedToken: string | null = null;

export function getAppToken(): string {
  const fromEnv = process.env.APP_TOKEN;
  if (fromEnv) return fromEnv;
  if (cachedToken) return cachedToken;
  try {
    if (existsSync(tokenPath)) {
      const saved = readFileSync(tokenPath, 'utf-8').trim();
      if (saved) {
        // 既存のトークンファイルも、権限が緩ければ締め直す。
        chmodPrivateFile(tokenPath);
        cachedToken = saved;
        return saved;
      }
    }
  } catch {
    // 読めなかったら新しいトークンを作る。
  }
  const token = randomBytes(24).toString('hex');
  ensurePrivateDir(dataDir);
  writePrivateFile(tokenPath, `${token}\n`);
  cachedToken = token;
  return token;
}

function tokenMatches(candidate: string | undefined): boolean {
  if (!candidate) return false;
  const expected = Buffer.from(getAppToken());
  const actual = Buffer.from(candidate);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);

function isLocalOrigin(origin: string): boolean {
  try {
    return LOCAL_HOSTNAMES.has(new URL(origin).hostname);
  } catch {
    return false;
  }
}

// クロスオリジンで API を呼べるのは、ローカルのブラウザだけ。
// Origin ヘッダーが無いリクエスト（curl や同一オリジン）は影響しない。
export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    if (!origin || isLocalOrigin(origin)) {
      callback(null, true);
      return;
    }
    callback(null, false);
  },
};

// このアプリはローカル専用。Host がローカルの名前でなければ、
// ローカルの待受アドレスを通ってきたリクエストではないので断る。
export function hostCheck(req: Request, res: Response, next: NextFunction): void {
  const hostname = (req.hostname ?? '').toLowerCase();
  if (LOCAL_HOSTNAMES.has(hostname)) {
    next();
    return;
  }
  res.status(403).json({ error: { code: 'FORBIDDEN_HOST', message: 'このアプリはローカル専用です' } });
}

// 簡易レート制限: 同一IPから1分に300回まで（メモリ上の数え上げ）。
const RATE_LIMIT = 300;
const RATE_WINDOW_MS = 60_000;
const hits = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const key = req.ip ?? 'unknown';
  const entry = hits.get(key);
  if (!entry || entry.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    next();
    return;
  }
  entry.count += 1;
  if (entry.count > RATE_LIMIT) {
    res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'リクエストが多すぎます。少し待ってから再試行してください' } });
    return;
  }
  next();
}

// ヘルスチェック以外の /api はトークンが要る。受け付けるのは
// x-app-token ヘッダーだけ。URLのクエリパラメータは、ブラウザ履歴や
// ログに残って漏れる恐れがあるため受け付けない。
export function requireToken(req: Request, res: Response, next: NextFunction): void {
  if (tokenMatches(req.header('x-app-token'))) {
    next();
    return;
  }
  res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'アプリトークンが必要です' } });
}
