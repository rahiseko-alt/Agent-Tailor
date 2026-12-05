import { describe, expect, it } from 'vitest';
import { MemorySheetsLedger } from '../src/sheet-memory';
import { handleText, type Deps } from '../src/logic';
import type { Parser, RawEntry } from '../src/parse';
import { toResult } from '../src/parse';

/** 仕様メモの実例3件を、AI の代わりに決まった答えで返す見本。 */
class ScriptedParser implements Parser {
  calls = 0;
  constructor(private answers: Record<string, RawEntry[]>, private fail = false, private healthTexts: string[] = []) {}
  async parse(text: string) {
    this.calls++;
    if (this.fail) throw new Error('down');
    return { entries: this.answers[text] ?? [], health: this.healthTexts.includes(text) };
  }
}

const T1 = '田中様宅訪問。自動車保険の更新を案内、来週火曜に見積を持参';
const T2 = '佐藤商店と鈴木様に電話。佐藤商店は火災保険の見直しで15日に訪問、鈴木様は不在で折り返し待ち';
const T3 = '山田様、医療保険の契約完了。書類は月曜に郵送済み';
const T4 = '田中様に見積持参。前向き、12/12に申込書を回収';
const ANSWERS: Record<string, RawEntry[]> = {
  [T1]: [{ customer: '田中様', did: '自動車保険の更新を案内', next: '見積を持参', nextDate: '2026-12-08' }],
  [T2]: [
    { customer: '佐藤商店', did: '電話', next: '訪問（火災保険の見直し）', nextDate: '2026-12-15' },
    { customer: '鈴木様', did: '電話・不在', next: '折り返し待ち', nextDate: '' },
  ],
  [T3]: [{ customer: '山田様', did: '医療保険の契約完了・書類郵送済み', next: '', nextDate: '' }],
  [T4]: [{ customer: '田中様', did: '見積持参', next: '申込書を回収', nextDate: '2026-12-12' }],
};

const HEALTH_BY_AI = '吉田様、最近ふさぎこんでいて仕事を休んでいるそう';

function setup(now = '2026-12-05T01:00:00Z', fail = false) {
  const ledger = new MemorySheetsLedger([
    { userId: 'U1', name: '青木', active: true },
    { userId: 'U2', name: '井上', active: true },
    { userId: 'U9', name: '退職者', active: false },
  ]);
  const parser = new ScriptedParser(ANSWERS, fail, [HEALTH_BY_AI]);
  let clock = new Date(now);
  const deps: Deps = { ledger, parser, now: () => clock };
  const send = (userId: string, text: string, id: string) => handleText({ userId, messageId: id, text }, deps);
  return { ledger, parser, deps, send, setNow: (s: string) => (clock = new Date(s)) };
}

describe('実例どおりに記録する', () => {
  it('実例1: 1件を「未」で記録し、内容を返す', async () => {
    const { send, ledger } = setup();
    const r = await send('U1', T1, 'm1');
    expect(r).toContain('記録しました');
    expect(r).toContain('12/8（火） 見積を持参');
    expect(ledger.list).toHaveLength(1);
    expect(ledger.list[0]).toMatchObject({ id: 'm1-1', member: '青木', customer: '田中様', status: '未', text: T1 });
  });
  it('実例2: 1通を2件に分け、日付の無い方は要確認', async () => {
    const { send, ledger } = setup();
    const r = await send('U1', T2, 'm2');
    expect(ledger.list.map((x) => [x.customer, x.status])).toEqual([
      ['佐藤商店', '未'],
      ['鈴木様', '要確認'],
    ]);
    expect(r).toContain('⚠要確認');
  });
  it('実例3: 次が無ければ完了として記録', async () => {
    const { send, ledger } = setup();
    const r = await send('U2', T3, 'm3');
    expect(ledger.list[0].status).toBe('済');
    expect(r).toContain('なし（完了）');
  });
});

describe('引き継ぎ（ゴール）', () => {
  it('ほかの営業が顧客名で引くと、経緯と今の予定が分かる', async () => {
    const { send, setNow } = setup();
    await send('U1', T1, 'm1');
    setNow('2026-12-08T03:00:00Z');
    await send('U1', T4, 'm4');
    const r = await send('U2', '田中さんは？', 'q1');
    expect(r).toContain('■田中様');
    expect(r).toContain('今の予定: 12/12（土） 申込書を回収（担当 青木）');
    expect(r.indexOf('見積持参')).toBeLessThan(r.indexOf('自動車保険の更新を案内'));
  });
  it('ほかの営業の予定は閉じない（直せるのは自分の分だけ）', async () => {
    const { send, ledger } = setup();
    await send('U1', T1, 'm1');
    await send('U2', T4, 'm4');
    expect(ledger.list.find((r) => r.id === 'm1-1')?.status).toBe('未');
    const r = await send('U1', '田中様は？', 'q');
    expect(r).toContain('見積を持参（担当 青木）');
    expect(r).toContain('申込書を回収（担当 井上）');
  });
  it('同じ顧客の新しい記録が入ると、前の予定は済になる', async () => {
    const { send, ledger } = setup();
    await send('U1', T1, 'm1');
    await send('U1', T4, 'm4');
    expect(ledger.list.find((r) => r.id === 'm1-1')?.status).toBe('済');
    expect(ledger.list.find((r) => r.id === 'm4-1')?.closed).toBe('m1-1');
  });
  it('記録の無い顧客', async () => {
    const { send } = setup();
    expect(await send('U2', '高橋様は？', 'q')).toContain('記録はありません');
  });
});

describe('期限切れの一覧', () => {
  it('日を過ぎた未の予定と、日付の無い予定を出す', async () => {
    const { send, setNow } = setup();
    await send('U1', T1, 'm1');
    await send('U1', T2, 'm2');
    await send('U2', T3, 'm3');
    setNow('2026-12-10T00:00:00Z');
    const r = await send('U2', '期限切れ', 'q');
    expect(r).toContain('【期限切れ 1件】');
    expect(r).toContain('12/8（火） 田中様: 見積を持参（青木）');
    expect(r).not.toContain('佐藤商店:');
    expect(r).toContain('鈴木様: 折り返し待ち');
    expect(r).not.toContain('山田様');
  });
  it('無ければそう返す', async () => {
    const { send } = setup();
    expect(await send('U1', '期限切れ', 'q')).toBe('期限切れの予定はありません。');
  });
});

describe('取り消し（自分の分だけ）', () => {
  it('最後の送信分を取り消し、閉じた前の予定を戻す', async () => {
    const { send, ledger } = setup();
    await send('U1', T1, 'm1');
    await send('U1', T4, 'm4');
    const r = await send('U1', '取り消し', 'u');
    expect(r).toContain('取り消しました');
    expect(ledger.list.find((x) => x.id === 'm4-1')?.status).toBe('取消');
    expect(ledger.list.find((x) => x.id === 'm1-1')?.status).toBe('未');
  });
  it('ほかの人の記録は取り消さない', async () => {
    const { send, ledger } = setup();
    await send('U1', T1, 'm1');
    expect(await send('U2', '取り消し', 'u')).toBe('取り消せる記録がありません。');
    expect(ledger.list[0].status).toBe('未');
  });
  it('取り消した記録は引いても出ない', async () => {
    const { send } = setup();
    await send('U1', T3, 'm3');
    await send('U1', '取り消し', 'u');
    expect(await send('U2', '山田様は？', 'q')).toContain('記録はありません');
  });
});

describe('守り', () => {
  it('名簿に無い人・無効の人は記録しない', async () => {
    const { send, ledger, parser } = setup();
    for (const u of ['UX', 'U9']) {
      const r = await send(u, T1, 'm');
      expect(r).toContain('登録されていません');
      expect(r).toContain(u);
    }
    expect(ledger.list).toHaveLength(0);
    expect(parser.calls).toBe(0);
  });
  it('健康の情報を含む文は AI にも送らず、記録しない', async () => {
    const { send, ledger, parser } = setup();
    const r = await send('U1', '鈴木様、来月入院予定とのこと。医療保険の案内は退院後に', 'h');
    expect(r).toContain('記録していません');
    expect(r).toContain('入院');
    expect(ledger.list).toHaveLength(0);
    expect(parser.calls).toBe(0);
  });
  it('言葉の一覧で見逃しても、AI が健康の情報と判定したら記録しない', async () => {
    const { send, ledger } = setup();
    const r = await send('U1', HEALTH_BY_AI, 'h2');
    expect(r).toContain('記録していません');
    expect(ledger.list).toHaveLength(0);
  });
  it('AI の返事に健康の印が無いときは、安全側（記録しない）に倒す', () => {
    expect(toResult({ entries: [] }).health).toBe(true);
    expect(toResult({ entries: [], health: 'no' }).health).toBe(true);
    expect(toResult({ entries: [], health: false }).health).toBe(false);
    expect(toResult(null)).toEqual({ entries: [], health: true });
  });
  it('顧客が読み取れない文は記録しない', async () => {
    const { send, ledger } = setup();
    expect(await send('U1', 'おつかれさまです', 'x')).toContain('記録していません');
    expect(ledger.list).toHaveLength(0);
  });
  it('AI が止まっていても記録せず、送り直しを頼む', async () => {
    const { send, ledger } = setup(undefined, true);
    expect(await send('U1', T1, 'm1')).toContain('もう一度送ってください');
    expect(ledger.list).toHaveLength(0);
  });
  it('同じ知らせが二度届いても二重に記録しない', async () => {
    const { send, ledger } = setup();
    await send('U1', T1, 'm1');
    expect(await send('U1', T1, 'm1')).toBe('この報告は記録済みです。');
    expect(ledger.list).toHaveLength(1);
  });
});
