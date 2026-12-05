import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { request, type IncomingMessage } from 'node:http';
import type { Server } from 'node:http';
import { copyFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeCsvValue } from './csv.js';

// 本物の server/data を汚さないよう、一時フォルダを使う。見本（seed.json）はデータの1つ上に置く決まり。
const testRoot = mkdtempSync(join(tmpdir(), 'payment-matching-security-'));
const seed = join(dirname(fileURLToPath(import.meta.url)), '../../seed.json');
mkdirSync(join(testRoot, 'data'));
copyFileSync(seed, join(testRoot, 'seed.json'));
copyFileSync(seed, join(testRoot, 'data', 'store.json'));
process.env.PAYMENT_MATCHING_DATA_DIR = join(testRoot, 'data');
process.env.APP_TOKEN = 'test-token-for-security-tests';

const { app } = await import('../index.js');

let server: Server;
let port = 0;

interface HttpResult { status: number; body: string }

function call(
  path: string,
  headers: Record<string, string> = {},
  method = 'GET',
  body?: string,
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers, method }, (res: IncomingMessage) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf-8') }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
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
    const res = await call('/api/data');
    expect(res.status).toBe(401);
  });

  it('rejects API calls with a wrong token with 401', async () => {
    const res = await call('/api/data', { 'x-app-token': 'wrong-token' });
    expect(res.status).toBe(401);
  });

  it('accepts API calls with the APP_TOKEN token', async () => {
    const res = await call('/api/data', { 'x-app-token': 'test-token-for-security-tests' });
    expect(res.status).toBe(200);
  });

  it('rejects the token as a query parameter (header only)', async () => {
    const res = await call('/api/export/csv?kind=unpaid&token=' + 'test-token-for-security-tests');
    expect(res.status).toBe(401);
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

describe('reset confirmation', () => {
  it('rejects a reset without an explicit confirm flag', async () => {
    const res = await call('/api/data/reset',
      { 'x-app-token': 'test-token-for-security-tests', 'content-type': 'application/json' },
      'POST', JSON.stringify({}));
    expect(res.status).toBe(400);
  });

  it('resets with confirm: true and keeps a backup of the previous data', async () => {
    const { readdirSync } = await import('node:fs');
    const { dataDir } = await import('./paths.js');
    const res = await call('/api/data/reset',
      { 'x-app-token': 'test-token-for-security-tests', 'content-type': 'application/json' },
      'POST', JSON.stringify({ confirm: true }));
    expect(res.status).toBe(200);
    const backups = readdirSync(dataDir).filter((f) => f.startsWith('store.backup-'));
    expect(backups.length).toBeGreaterThanOrEqual(1);
  });
});

describe('csv injection guard', () => {
  it('prefixes cells that start with formula characters', () => {
    expect(sanitizeCsvValue('=1+1')).toBe("'=1+1");
    expect(sanitizeCsvValue('+SUM(A1)')).toBe("'+SUM(A1)");
    expect(sanitizeCsvValue('-2')).toBe("'-2");
    expect(sanitizeCsvValue('@cmd')).toBe("'@cmd");
    expect(sanitizeCsvValue('通常の名前')).toBe('通常の名前');
    expect(sanitizeCsvValue(88000)).toBe('88000');
  });

  it('strips leading spaces and tabs before judging a cell', () => {
    expect(sanitizeCsvValue('  =1+1')).toBe("'=1+1");
    expect(sanitizeCsvValue('\t@cmd')).toBe("'@cmd");
    expect(sanitizeCsvValue(' \t -2')).toBe("'-2");
    expect(sanitizeCsvValue('  通常の名前')).toBe('通常の名前');
  });
});
