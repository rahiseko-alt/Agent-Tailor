import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createApp, type Bindings, type Runtime } from '../src/index';
import { MemorySheetsLedger } from '../src/sheet-memory';

const SECRET = 'test-secret';
const sign = (body: string) => createHmac('sha256', SECRET).update(body).digest('base64');
const ENV = { CHANNEL_SECRET: SECRET } as Bindings;

function setup() {
  const replies: [string, string][] = [];
  const ledger = new MemorySheetsLedger([{ userId: 'U1', name: '青木', active: true }]);
  const rt: Runtime = {
    deps: {
      ledger,
      parser: { parse: async () => ({ health: false, entries: [{ customer: '田中様', did: '訪問', next: '見積持参', nextDate: '2026-12-08' }] }) },
      now: () => new Date('2026-12-05T01:00:00Z'),
    },
    reply: async (t, x) => void replies.push([t, x]),
  };
  return { app: createApp(() => rt), rt, replies, ledger };
}

const event = (message: object, source: object = { type: 'user', userId: 'U1' }) =>
  JSON.stringify({ destination: 'x', events: [{ type: 'message', replyToken: 'r1', source, message, timestamp: 0, mode: 'active', webhookEventId: 'w', deliveryContext: { isRedelivery: false } }] });

const post = (app: ReturnType<typeof createApp>, body: string, sig?: string, ctx?: object) =>
  app.request('/webhook', { method: 'POST', body, headers: sig ? { 'x-line-signature': sig } : {} }, ENV, ctx as never);

describe('LINE の受け口（LINE 公式の Hono の見本の形）', () => {
  it('署名が正しければ記録して返事する', async () => {
    const { app, replies, ledger } = setup();
    const body = event({ type: 'text', id: 'm1', text: '田中様宅訪問' });
    const res = await post(app, body, sign(body));
    expect(res.status).toBe(200);
    expect(replies[0]).toEqual(['r1', expect.stringContaining('記録しました')]);
    expect(ledger.list).toHaveLength(1);
  });
  it('署名が無い・違うときは何もしない（なりすまし対策）', async () => {
    const { app, replies, ledger } = setup();
    const body = event({ type: 'text', id: 'm1', text: '田中様宅訪問' });
    expect((await post(app, body)).status).toBe(401);
    expect((await post(app, body, sign(body + 'x'))).status).toBe(401);
    expect(replies).toHaveLength(0);
    expect(ledger.list).toHaveLength(0);
  });
  it('本番では LINE に先に OK を返し、記録は裏で行う', async () => {
    const { app, replies, ledger } = setup();
    const pending: Promise<unknown>[] = [];
    const body = event({ type: 'text', id: 'm5', text: '田中様宅訪問' });
    const res = await post(app, body, sign(body), { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {} });
    expect(res.status).toBe(200);
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    expect(replies[0][1]).toContain('記録しました');
    expect(ledger.list).toHaveLength(1);
  });
  it('写真やスタンプは記録せず、文字で送るよう返す', async () => {
    const { app, replies, ledger } = setup();
    const body = event({ type: 'image', id: 'm2' });
    await post(app, body, sign(body));
    expect(replies[0][1]).toContain('文字の報告だけ');
    expect(ledger.list).toHaveLength(0);
  });
  it('グループからの文は扱わない', async () => {
    const { app, replies } = setup();
    const body = event({ type: 'text', id: 'm3', text: '田中様宅訪問' }, { type: 'group', groupId: 'G', userId: 'U1' });
    await post(app, body, sign(body));
    expect(replies).toHaveLength(0);
  });
  it('台帳が止まっていたら、記録できたか確かめるよう返す', async () => {
    const { app, rt, replies } = setup();
    rt.deps.ledger.members = async () => {
      throw new Error('down');
    };
    const body = event({ type: 'text', id: 'm4', text: '田中様宅訪問' });
    await post(app, body, sign(body));
    expect(replies[0][1]).toContain('確かめられませんでした');
  });
});
