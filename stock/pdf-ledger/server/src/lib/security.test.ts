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
    const res = await call('/api/documents');
    expect(res.status).toBe(401);
  });

  it('rejects API calls with a wrong token with 401', async () => {
    const res = await call('/api/documents', { 'x-app-token': 'wrong-token' });
    expect(res.status).toBe(401);
  });

  it('accepts API calls with the APP_TOKEN token', async () => {
    const res = await call('/api/documents', { 'x-app-token': 'test-token-for-security-tests' });
    expect(res.status).toBe(200);
  });

  it('rejects the token passed as a query parameter with 401', async () => {
    // Tokens are never accepted in the URL (history / log leakage).
    const res = await call('/api/documents?token=test-token-for-security-tests');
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

describe('sanitizeCsvValue', () => {
  it('prefixes formula-like cells with a single quote', () => {
    expect(sanitizeCsvValue('=1+1')).toBe("'=1+1");
    expect(sanitizeCsvValue('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(sanitizeCsvValue('-2')).toBe("'-2");
    expect(sanitizeCsvValue('@cmd')).toBe("'@cmd");
  });

  it('leaves ordinary values untouched', () => {
    expect(sanitizeCsvValue('家賃 11月分')).toBe('家賃 11月分');
    expect(sanitizeCsvValue(12000)).toBe('12000');
  });

  it('strips leading spaces and tabs before judging a cell', () => {
    expect(sanitizeCsvValue('  =1+1')).toBe("'=1+1");
    expect(sanitizeCsvValue('\t@cmd')).toBe("'@cmd");
    expect(sanitizeCsvValue(' \t -2')).toBe("'-2");
    // Ordinary values keep their leading whitespace.
    expect(sanitizeCsvValue('  家賃 11月分')).toBe('  家賃 11月分');
  });
});
