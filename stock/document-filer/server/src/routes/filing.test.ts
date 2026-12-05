import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { request, type IncomingMessage, type Server } from 'node:http';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// データ置き場を「一時フォルダ/data」に向ける。seed は store の仕様で
// data の1つ上（ここでは一時フォルダ直下）から読まれる。
const root = mkdtempSync(join(tmpdir(), 'document-filer-reset-'));
const dataDir = join(root, 'data');
mkdirSync(dataDir, { recursive: true });
process.env.DOCUMENT_FILER_DATA_DIR = dataDir;

const TEST_TOKEN = 'test-token-for-reset-tests';
process.env.APP_TOKEN = TEST_TOKEN;

writeFileSync(join(root, 'seed.json'), JSON.stringify({
  rules: [{ id: 'r1', name: '請求書', keywords: ['請求書'], docType: '請求書', folderPattern: '{年月}/{種別}' }],
  ledger: [],
}), 'utf-8');

const { app } = await import('../index.js');
const { inboxDir, filedDir } = await import('../services/filer.js');

let server: Server;
let port = 0;

function postReset(): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port, path: '/api/data/reset', method: 'POST',
      headers: { 'x-app-token': TEST_TOKEN },
    }, (res: IncomingMessage) => {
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

describe('POST /api/data/reset', () => {
  it('resets the store but never deletes files from inbox or filed folders', async () => {
    // 利用者の実書類を模したファイルを、両フォルダに置いておく。
    const userInboxFile = join(inboxDir, '請求書_ほんもの_20261203.pdf');
    writeFileSync(userInboxFile, 'real document', 'utf-8');
    const filedSubDir = join(filedDir, '2026-12', '請求書');
    mkdirSync(filedSubDir, { recursive: true });
    const userFiledFile = join(filedSubDir, '2026-12-03_ほんもの_請求書.pdf');
    writeFileSync(userFiledFile, 'already filed', 'utf-8');
    // 見本と同名のファイルが既にある場合は、その内容を守る。
    const sampleCollision = join(inboxDir, 'scan001.pdf');
    writeFileSync(sampleCollision, 'user version', 'utf-8');

    const res = await postReset();
    expect(res.status).toBe(200);

    // 実書類は両フォルダとも無事で、内容も変わっていない。
    expect(readFileSync(userInboxFile, 'utf-8')).toBe('real document');
    expect(readFileSync(userFiledFile, 'utf-8')).toBe('already filed');
    expect(readFileSync(sampleCollision, 'utf-8')).toBe('user version');
    // 無かった見本ファイルは補われている。
    expect(existsSync(join(inboxDir, '領収書_みなとこうぼう_2026-12-01.pdf'))).toBe(true);
    // store は seed の内容に戻っている。
    const parsed = JSON.parse(res.body) as { data: { rules: unknown[]; ledger: unknown[] } };
    expect(parsed.data.rules).toHaveLength(1);
    expect(parsed.data.ledger).toHaveLength(0);
    expect(dirname(inboxDir)).toBe(dataDir);
  });
});
