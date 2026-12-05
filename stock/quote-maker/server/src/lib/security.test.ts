import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { request, type IncomingMessage } from 'node:http';
import type { Server } from 'node:http';
import { sanitizeCsvValue } from './csv.js';

process.env.APP_TOKEN = 'test-token-for-security-tests';

const { app } = await import('../index.js');

let server: Server;
let port = 0;

interface HttpResult { status: number; body: string }

function call(path: string, headers: Record<string, string> = {}): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers }, (res: IncomingMessage) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf-8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

beforeAll(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  port = typeof address === 'object' && address ? address.port : 0;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('app token authentication', () => {
  it('rejects API calls without a token with 401', async () => {
    const res = await call('/api/quotes');
    expect(res.status).toBe(401);
  });

  it('rejects API calls with a wrong token with 401', async () => {
    const res = await call('/api/quotes', { 'x-app-token': 'wrong-token' });
    expect(res.status).toBe(401);
  });

  it('rejects the correct token when it is passed in the URL query with 401', async () => {
    const res = await call('/api/quotes?token=test-token-for-security-tests');
    expect(res.status).toBe(401);
  });

  it('accepts API calls with the APP_TOKEN token', async () => {
    const res = await call('/api/quotes', { 'x-app-token': 'test-token-for-security-tests' });
    expect(res.status).toBe(200);
  });

  it('keeps the health check open without a token', async () => {
    const res = await call('/api/health');
    expect(res.status).toBe(200);
  });

  it('rejects a non-local Host header with 403', async () => {
    const res = await call('/api/health', { host: 'evil.example.com' });
    expect(res.status).toBe(403);
  });
});

describe('sanitizeCsvValue', () => {
  it('prefixes formula-like cells with a single quote', () => {
    expect(sanitizeCsvValue('=1+1')).toBe("'=1+1");
    expect(sanitizeCsvValue('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(sanitizeCsvValue('-2')).toBe("'-2");
    expect(sanitizeCsvValue('@cmd')).toBe("'@cmd");
  });

  it('leaves ordinary values untouched', () => {
    expect(sanitizeCsvValue('株式会社あおぞら商店')).toBe('株式会社あおぞら商店');
    expect(sanitizeCsvValue(12000)).toBe('12000');
  });
});
