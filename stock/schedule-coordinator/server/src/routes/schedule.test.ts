import { promises as fs } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DefaultSettings } from '@schedule-tailor/shared';
import type { Booking } from '@schedule-tailor/shared';

const DATE = '2026-12-10';
const now = '2026-12-01T00:00:00.000Z';

function booking(id: string, startTime: string, endTime: string, status: Booking['status']): Booking {
  return {
    contact: '',
    counterpartName: '見本商事',
    createdAt: now,
    date: DATE,
    endTime,
    id,
    note: '',
    slotId: null,
    startTime,
    status,
    title: '打ち合わせ',
    updatedAt: now,
  };
}

let baseUrl: string;
let server: http.Server;

function request(method: string, pathName: string, body?: unknown): Promise<{ body: string; status: number }> {
  return new Promise((resolve, reject) => {
    const url = new URL(pathName, baseUrl);
    const req = http.request(
      {
        headers: { 'Content-Type': 'application/json' },
        hostname: url.hostname,
        method,
        path: url.pathname,
        port: url.port,
      },
      (res) => {
        let text = '';
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => resolve({ body: text, status: res.statusCode ?? 0 }));
      },
    );
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

beforeAll(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'schedule-routes-'));
  const dataDir = path.join(root, 'data');
  await fs.mkdir(dataDir, { recursive: true });
  const initial = {
    bookings: [
      booking('a', '10:00', '11:00', 'confirmed'),
      booking('b', '10:30', '11:30', 'tentative'),
      booking('c', '13:00', '14:00', 'confirmed'),
    ],
    settings: { ...DefaultSettings, updatedAt: now },
    slots: [],
  };
  await fs.writeFile(path.join(dataDir, 'store.json'), JSON.stringify(initial), 'utf-8');
  process.env.APP_DATA_DIR = dataDir;
  const { scheduleRouter } = await import('./schedule.js');
  const app = express();
  app.use(express.json());
  app.use('/api/schedule', scheduleRouter);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => { server.once('listening', resolve); });
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => { server.close(() => resolve()); });
});

describe('予約の更新APIの重複チェック', () => {
  it('仮押さえを、確定済みと重なる内容で確定に更新したら409で断る', async () => {
    const res = await request('PUT', '/api/schedule/bookings/b', { status: 'confirmed' });
    expect(res.status).toBe(409);
  });

  it('確定済みの予定を、別の確定済みと重なる時刻へ更新したら409で断る', async () => {
    const res = await request('PUT', '/api/schedule/bookings/c', { startTime: '10:30', endTime: '11:30' });
    expect(res.status).toBe(409);
  });

  it('重ならない更新は通る', async () => {
    const res = await request('PUT', '/api/schedule/bookings/c', { startTime: '15:00', endTime: '16:00' });
    expect(res.status).toBe(200);
    const parsed = JSON.parse(res.body) as { data: Booking };
    expect(parsed.data.startTime).toBe('15:00');
    expect(parsed.data.status).toBe('confirmed');
  });

  it('仮押さえのままの更新は重なっていても通る（確定の時点で止める作り）', async () => {
    const res = await request('PUT', '/api/schedule/bookings/b', { note: '先方返事待ち' });
    expect(res.status).toBe(200);
  });
});
