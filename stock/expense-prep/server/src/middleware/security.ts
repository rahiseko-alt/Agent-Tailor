import { randomBytes, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { CorsOptions } from 'cors';
import type { NextFunction, Request, Response } from 'express';
import { getDataDir } from '../lib/store.js';

// この道具は本人のPCの中だけで使う前提。待受・接続元・Host は localhost 系に限る。
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function hostnameOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(`http://${value}`).hostname;
  } catch {
    return null;
  }
}

export const localCorsOptions: CorsOptions = {
  origin(origin, callback) {
    // ブラウザ以外（curl等、Originなし）は許可。ブラウザからは localhost 系だけ。
    if (!origin) { callback(null, true); return; }
    let hostname: string | null = null;
    try { hostname = new URL(origin).hostname; } catch { hostname = null; }
    if (hostname && LOCAL_HOSTNAMES.has(hostname)) callback(null, true);
    else callback(new Error('許可されていない接続元です'));
  },
};

export function hostGuard(req: Request, res: Response, next: NextFunction): void {
  const hostname = hostnameOf(req.headers.host);
  if (!hostname || !LOCAL_HOSTNAMES.has(hostname)) {
    res.status(403).json({ error: { code: 'FORBIDDEN_HOST', message: 'この接続元からは使えません' } });
    return;
  }
  next();
}

// /api への簡易レート制限: 同一IPから1分間に300回まで（メモリ上の簡易実装）。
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
    res.status(429).json({ error: { code: 'RATE_LIMITED', message: '短時間に多くの要求が来ました。少し待ってからお試しください' } });
    return;
  }
  next();
}

/**
 * APIトークンを用意する。優先順位: 環境変数 APP_TOKEN → server/data/.token（無ければ生成して保存）。
 * .token は実行時データとして Git管理外にする。
 */
export async function resolveAppToken(): Promise<string> {
  const fromEnv = process.env.APP_TOKEN;
  if (fromEnv) return fromEnv;
  const dataDir = getDataDir();
  const tokenPath = path.join(dataDir, '.token');
  try {
    const existing = (await fs.readFile(tokenPath, 'utf-8')).trim();
    if (existing) return existing;
  } catch {
    // 無ければ作る。
  }
  const token = randomBytes(24).toString('hex');
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(tokenPath, `${token}\n`, { encoding: 'utf-8', mode: 0o600 });
  return token;
}

export function requireToken(expectedToken: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    // ヘルスチェックだけはトークンなしで答える。
    if (req.path === '/health') { next(); return; }
    const given = req.headers['x-app-token'];
    const givenBuffer = Buffer.from(typeof given === 'string' ? given : '');
    const expectedBuffer = Buffer.from(expectedToken);
    if (givenBuffer.length !== expectedBuffer.length || !timingSafeEqual(givenBuffer, expectedBuffer)) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: '認証が必要です' } });
      return;
    }
    next();
  };
}
