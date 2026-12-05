import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextFunction, Request, Response } from 'express';
import type { CorsOptions } from 'cors';
import { chmodPrivateFile, ensurePrivateDir, writePrivateFile } from './file-perms.js';

export const dataDir = process.env.PDF_LEDGER_DATA_DIR
  ?? join(dirname(fileURLToPath(import.meta.url)), '../../data');
const tokenPath = join(dataDir, '.token');

let cachedToken: string | null = null;

// The app token guards every /api route. Priority: the APP_TOKEN environment
// variable (used by tests and deployments), then server/data/.token, which is
// generated on first start and is never committed to Git.
export function getAppToken(): string {
  const fromEnv = process.env.APP_TOKEN;
  if (fromEnv) return fromEnv;
  if (cachedToken) return cachedToken;
  try {
    if (existsSync(tokenPath)) {
      const saved = readFileSync(tokenPath, 'utf-8').trim();
      if (saved) {
        // Tighten permissions on a token file left by an older version.
        chmodPrivateFile(tokenPath);
        cachedToken = saved;
        return saved;
      }
    }
  } catch { /* fall through and generate a fresh token */ }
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

// Only local browser origins may call the API cross-origin. Requests without
// an Origin header (curl, same-origin navigation) are unaffected.
export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    if (!origin || isLocalOrigin(origin)) { callback(null, true); return; }
    callback(null, false);
  },
};

// This app is local-only: a Host header that is not a local name means the
// request did not come through the local address we listen on.
export function hostCheck(req: Request, res: Response, next: NextFunction): void {
  const hostname = (req.hostname ?? '').toLowerCase();
  if (LOCAL_HOSTNAMES.has(hostname)) { next(); return; }
  res.status(403).json({ error: { code: 'FORBIDDEN_HOST', message: 'このアプリはローカル専用です' } });
}

// Simple in-memory rate limit: at most 300 requests per minute per IP.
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

// Every /api route except the health check needs the app token, and only in
// the x-app-token header. Tokens are never accepted in the URL: query
// strings leak into browser history, logs and shared screenshots.
export function requireToken(req: Request, res: Response, next: NextFunction): void {
  if (tokenMatches(req.header('x-app-token'))) { next(); return; }
  res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'アプリトークンが必要です' } });
}
