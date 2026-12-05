import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// テスト用のデータ置き場に差し替えてから、ルーターを読み込む。
const workDir = mkdtempSync(path.join(tmpdir(), 'expense-prep-test-'));
process.env.APP_DATA_DIR = path.join(workDir, 'data');
delete process.env.EXPENSE_OCR_DIR;
mkdirSync(path.join(workDir, 'src'), { recursive: true });
writeFileSync(path.join(workDir, 'src', 'seed.json'), '[]', 'utf-8');

const { expensesRouter } = await import('./expenses.js');

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const TEXT_BYTES = Buffer.from('this is not an image', 'utf-8');

let server: Server;
let baseUrl = '';

beforeAll(async () => {
  const app = express();
  app.use('/api/expenses', expensesRouter);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function postPhoto(bytes: Buffer, filename: string, type: string): Promise<number> {
  const form = new FormData();
  form.append('photo', new Blob([new Uint8Array(bytes)], { type }), filename);
  const res = await fetch(`${baseUrl}/api/expenses/from-photo`, { body: form, method: 'POST' });
  return res.status;
}

describe('POST /from-photo の画像実体検査', () => {
  it('画像でないファイルをJPEGと偽ると400で拒否する', async () => {
    await expect(postPhoto(TEXT_BYTES, 'receipt.jpg', 'image/jpeg')).resolves.toBe(400);
  });

  it('実体がPNGなのにMIMEがJPEGのファイルは400で拒否する', async () => {
    await expect(postPhoto(PNG_BYTES, 'receipt.png', 'image/jpeg')).resolves.toBe(400);
  });

  it('実体がJPEGなのに拡張子が.pngのファイルは400で拒否する', async () => {
    await expect(postPhoto(JPEG_BYTES, 'receipt.png', 'image/jpeg')).resolves.toBe(400);
  });

  it('実体・MIME・拡張子が一致するJPEGは形式検査を通す（OCR未設定のため503）', async () => {
    await expect(postPhoto(JPEG_BYTES, 'receipt.jpg', 'image/jpeg')).resolves.toBe(503);
  });
});
