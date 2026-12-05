import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createApp, type Bindings, type Runtime } from '../src/index';
import { MemorySheetsLedger } from '../src/sheet-memory';
import { CliParser } from './cli-parser';

// 見本の確認画面。本物の LINE・台帳の代わりに、この画面と手元の台帳（メモリ）を使う。
// LINE からの知らせと同じ形・同じ署名で受け口（createApp の /webhook）を呼ぶので、受け口の中身は本番と同じ。
const SECRET = 'demo-secret';
const ledger = new MemorySheetsLedger([
  { userId: 'U-aoki', name: '青木', active: true },
  { userId: 'U-inoue', name: '井上', active: true },
  { userId: 'U-taishoku', name: '退職者', active: false },
]);
const fixedNow = process.env.DEMO_NOW ? new Date(process.env.DEMO_NOW) : null;
let lastReply = '';
const rt: Runtime = {
  deps: { ledger, parser: new CliParser(), now: () => fixedNow ?? new Date() },
  reply: async (_t, text) => void (lastReply = text),
};
let seq = 1;
const app = createApp(() => rt);

const page = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
    return;
  }
  if (req.method === 'GET' && req.url === '/ledger') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(await ledger.rows()));
    return;
  }
  if (req.method === 'POST' && req.url === '/send') {
    let raw = '';
    for await (const c of req) raw += c;
    const { userId, text } = JSON.parse(raw);
    const body = JSON.stringify({
      destination: 'demo',
      events: [{ type: 'message', replyToken: `r${seq}`, source: { type: 'user', userId }, message: { type: 'text', id: String(1000 + seq++), text }, timestamp: Date.now(), mode: 'active', webhookEventId: 'w', deliveryContext: { isRedelivery: false } }],
    });
    const sig = createHmac('sha256', SECRET).update(body).digest('base64');
    lastReply = '';
    await app.request('/webhook', { method: 'POST', body, headers: { 'x-line-signature': sig } }, { CHANNEL_SECRET: SECRET } as Bindings);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ reply: lastReply }));
    return;
  }
  res.writeHead(404).end();
}).listen(Number(process.env.PORT ?? 4310), '127.0.0.1', () => console.log(`見本の確認画面: http://127.0.0.1:${process.env.PORT ?? 4310}`));
