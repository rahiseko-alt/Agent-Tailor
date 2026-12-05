import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import cors from 'cors';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hostGuard, localCorsOptions, rateLimit, requireToken, resolveAppToken } from './security.js';

const TOKEN = 'test-token-1234567890';
let baseUrl: string;
let server: http.Server;

function request(path: string, headers: Record<string, string> = {}): Promise<{ body: string; status: number }> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const req = http.request(
      { headers, hostname: url.hostname, method: 'GET', path: url.pathname + url.search, port: url.port },
      (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve({ body, status: res.statusCode ?? 0 }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

beforeAll(async () => {
  process.env.APP_TOKEN = TOKEN;
  const app = express();
  app.use(hostGuard);
  app.use(cors(localCorsOptions));
  app.get('/api/health', (_req, res) => { res.json({ data: { ok: true } }); });
  app.use('/api', rateLimit, requireToken(TOKEN));
  app.get('/api/schedule/bookings', (_req, res) => { res.json({ data: [] }); });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => { server.once('listening', resolve); });
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => { server.close(() => resolve()); });
});

describe('security', () => {
  it('APP_TOKEN があればそのトークンを使う', async () => {
    await expect(resolveAppToken()).resolves.toBe(TOKEN);
  });

  it('ヘルスチェックはトークンなしで答える', async () => {
    const res = await request('/api/health');
    expect(res.status).toBe(200);
  });

  it('トークンが無いAPI呼び出しは401', async () => {
    const res = await request('/api/schedule/bookings');
    expect(res.status).toBe(401);
  });

  it('トークンが違うAPI呼び出しは401', async () => {
    const res = await request('/api/schedule/bookings', { 'x-app-token': 'wrong-token' });
    expect(res.status).toBe(401);
  });

  it('URLクエリのトークンは受け付けず401', async () => {
    const res = await request(`/api/schedule/bookings?token=${TOKEN}`);
    expect(res.status).toBe(401);
  });

  it('正しいトークンでAPIが使える', async () => {
    const res = await request('/api/schedule/bookings', { 'x-app-token': TOKEN });
    expect(res.status).toBe(200);
  });

  it('localhost以外のHostは403', async () => {
    const res = await request('/api/health', { host: 'evil.example.com' });
    expect(res.status).toBe(403);
  });
});
