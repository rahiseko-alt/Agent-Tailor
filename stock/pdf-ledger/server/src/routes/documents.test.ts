import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { request, type IncomingMessage, type Server } from 'node:http';
import {
  existsSync, mkdtempSync, readFileSync, readdirSync, statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dataDir = mkdtempSync(join(tmpdir(), 'pdf-ledger-documents-'));
process.env.PDF_LEDGER_DATA_DIR = dataDir;

const TEST_TOKEN = 'test-token-for-documents-tests';
process.env.APP_TOKEN = TEST_TOKEN;

const { app } = await import('../index.js');
const { uploadsDir } = await import('../lib/store.js');

let server: Server;
let port = 0;

function multipartBody(fileName: string, content: Buffer): { body: Buffer; contentType: string } {
  const boundary = '----vitest-boundary-documents';
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: application/pdf\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    body: Buffer.concat([head, content, tail]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function postPdf(fileName: string, content: Buffer): Promise<{ status: number; body: string }> {
  const { body, contentType } = multipartBody(fileName, content);
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port, path: '/api/documents', method: 'POST',
      headers: {
        'x-app-token': TEST_TOKEN,
        'content-type': contentType,
        'content-length': body.length,
      },
    }, (res: IncomingMessage) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf-8') }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

function uploadedFiles(): string[] {
  if (!existsSync(uploadsDir)) return [];
  return readdirSync(uploadsDir).filter((name) => name.endsWith('.pdf'));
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

describe('POST /api/documents', () => {
  it('deletes the uploaded file when parsing fails', async () => {
    const corrupt = Buffer.from('%PDF-1.7 this is not a real pdf body at all');
    const res = await postPdf('broken.pdf', corrupt);
    expect(res.status).toBe(400);
    const parsed = JSON.parse(res.body) as { error: { code: string } };
    expect(parsed.error.code).toBe('PDF_PARSE_FAILED');
    // 解析に失敗したファイルは、保存先に残らない。
    expect(uploadedFiles()).toEqual([]);
  });

  it('stores a successfully parsed upload with 0600 permissions', async () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const sample = readFileSync(join(here, '../../../samples/sample-statement.pdf'));
    const res = await postPdf('sample-statement.pdf', sample);
    expect(res.status).toBe(201);
    const parsed = JSON.parse(res.body) as { data: { status: string; pageCount: number } };
    expect(parsed.data.status).toBe('parsed');
    const files = uploadedFiles();
    expect(files).toHaveLength(1);
    expect(statSync(join(uploadsDir, files[0])).mode & 0o777).toBe(0o600);
    expect(statSync(uploadsDir).mode & 0o777).toBe(0o700);
  });
});
