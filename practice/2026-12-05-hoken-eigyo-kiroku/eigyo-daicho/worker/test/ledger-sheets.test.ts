import { generateKeyPairSync } from 'node:crypto';
import { decodeJwt } from 'jose';
import { describe, expect, it } from 'vitest';
import { SHEET } from '../src/config';
import { getAccessToken } from '../src/google-auth';
import type { Row } from '../src/ledger';
import { SheetsLedger, type OpenSheet } from '../src/ledger-sheets';
import { MemorySheet } from '../src/sheet-memory';
import { overdueText } from '../src/logic';

function setup() {
  const sheets: Record<string, MemorySheet> = { [SHEET.records]: new MemorySheet(), [SHEET.members]: new MemorySheet() };
  const opened: string[] = [];
  const open: OpenSheet = async (title) => {
    opened.push(title);
    return sheets[title];
  };
  return { ledger: new SheetsLedger(open), sheets, opened };
}

const row = (id: string, extra: Partial<Row> = {}): Row => ({
  id, at: '2026-12-05T01:00:00.000Z', member: '青木', customer: '田中様', did: '訪問', next: '見積', nextDate: '2026-12-08',
  status: '未', text: '田中様宅訪問', userId: 'U1', closed: '', ...extra,
});

describe('台帳（google-spreadsheet でつなぐ）', () => {
  it('見出しの名前で足して読み返せる。数式として動かさない（RAW）で書く', async () => {
    const { ledger, sheets } = setup();
    expect(await ledger.append([row('m1-1', { did: '=IMPORTXML("http://x")' })], [])).toBe(1);
    expect(sheets[SHEET.records].raws).toEqual([true]);
    expect(sheets[SHEET.records].data[0]['記録ID']).toBe('m1-1');
    expect(await ledger.rows()).toEqual([row('m1-1', { did: '=IMPORTXML("http://x")' })]);
  });
  it('同じ記録IDが二度届いても二重に足さない', async () => {
    const { ledger, sheets } = setup();
    await ledger.append([row('m1-1')], []);
    expect(await ledger.append([row('m1-1')], [])).toBe(0);
    expect(sheets[SHEET.records].data).toHaveLength(1);
  });
  it('新しい記録で前の予定を済にし、取り消すと戻す', async () => {
    const { ledger } = setup();
    await ledger.append([row('m1-1')], []);
    await ledger.append([row('m2-1', { closed: 'm1-1' })], ['m1-1']);
    expect((await ledger.rows()).map((r) => r.status)).toEqual(['済', '未']);
    expect((await ledger.undoLast('U1')).map((r) => r.id)).toEqual(['m2-1']);
    expect((await ledger.rows()).map((r) => r.status)).toEqual(['未', '取消']);
  });
  it('済にする・取り消す・戻すときも RAW で書き直す（元の文が数式として動かない）', async () => {
    const { ledger, sheets } = setup();
    await ledger.append([row('m1-1', { did: '=HYPERLINK("http://x")' })], []);
    await ledger.append([row('m2-1', { closed: 'm1-1' })], ['m1-1']);
    await ledger.undoLast('U1');
    expect(sheets[SHEET.records].raws.length).toBeGreaterThan(2);
    expect(sheets[SHEET.records].raws.every((x) => x)).toBe(true);
  });
  it('社長が表で手で直した日付（2026/12/1 など）もそろえて読み、期限切れに出る', async () => {
    const { ledger, sheets } = setup();
    await ledger.append([row('m1-1')], []);
    sheets[SHEET.records].data[0]['次の日付'] = '2026/12/1';
    const rows = await ledger.rows();
    expect(rows[0].nextDate).toBe('2026-12-01');
    expect(overdueText(rows, '2026-12-05')).toContain('田中様');
    sheets[SHEET.records].data[0]['次の日付'] = '2026年12月3日';
    expect((await ledger.rows())[0].nextDate).toBe('2026-12-03');
  });
  it('ほかの人の記録は取り消さない', async () => {
    const { ledger } = setup();
    await ledger.append([row('m1-1')], []);
    expect(await ledger.undoLast('U2')).toEqual([]);
  });
  it('名簿: 「はい」かチェックの印（TRUE）だけ有効。空欄・「いいえ」は無効', async () => {
    const { ledger, sheets } = setup();
    sheets[SHEET.members].data.push(
      { LINEの番号: 'U1', 名前: '青木', 有効: 'はい' },
      { LINEの番号: 'U2', 名前: '井上', 有効: '' },
      { LINEの番号: 'U3', 名前: '上田', 有効: 'TRUE' },
      { LINEの番号: 'U9', 名前: '退職者', 有効: 'いいえ' },
      { LINEの番号: '', 名前: '空行', 有効: 'はい' },
    );
    expect(await ledger.members()).toEqual([
      { userId: 'U1', name: '青木', active: true },
      { userId: 'U2', name: '井上', active: false },
      { userId: 'U3', name: '上田', active: true },
      { userId: 'U9', name: '退職者', active: false },
    ]);
  });
});

describe('Google の入場券（jose でつなぐ）', () => {
  it('サービスアカウントの鍵で署名した書類を送り、入場券を受け取る', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const key = JSON.stringify({ client_email: 'bot@x.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
    let sent: URLSearchParams | null = null;
    const fake = (async (_url: string, init: RequestInit) => {
      sent = init.body as URLSearchParams;
      return new Response(JSON.stringify({ access_token: 'tok' }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await getAccessToken(key, fake, Date.parse('2026-12-05T00:00:00Z'))).toBe('tok');
    const claims = decodeJwt(sent!.get('assertion')!);
    expect(claims).toMatchObject({ iss: 'bot@x.iam.gserviceaccount.com', aud: 'https://oauth2.googleapis.com/token', scope: 'https://www.googleapis.com/auth/spreadsheets' });
    expect(sent!.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
  });
  it('入場券をもらえなければ止める', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const key = JSON.stringify({ client_email: 'a', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
    const fake = (async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })) as unknown as typeof fetch;
    await expect(getAccessToken(key, fake)).rejects.toThrow('invalid_grant');
  });
});
