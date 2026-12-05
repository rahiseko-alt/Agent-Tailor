import Anthropic from '@anthropic-ai/sdk';
import { CONFIG } from './config';
import { isImplausible, isValidIsoDate, withWeekday } from './dates';

/** AI が返す1件分（顧客ごと）。 */
export interface RawEntry {
  customer: string;
  did: string;
  next: string;
  nextDate: string; // YYYY-MM-DD。分からなければ空
}

export type Status = '未' | '済' | '要確認';

export interface Entry {
  customer: string;
  did: string;
  next: string;
  nextDate: string;
  status: Status;
  note: string; // 要確認の理由
}

export interface ParseResult {
  entries: RawEntry[];
  health: boolean; // AI が健康の情報を見つけたか（言葉の一覧の見逃しを拾う二重の守り）
}

export interface Parser {
  parse(text: string, today: string): Promise<ParseResult>;
}

export const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['health', 'entries'],
  properties: {
    health: { type: 'boolean', description: '健康の情報（病気・けが・通院・妊娠・心の状態・介護の状態など）が書かれていれば true' },
    entries: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['customer', 'did', 'next', 'nextDate'],
        properties: {
          customer: { type: 'string', description: '顧客名。書かれたとおり（敬称も残す）' },
          did: { type: 'string', description: 'やったこと。短く' },
          next: { type: 'string', description: '次にやること。無ければ空' },
          nextDate: { type: 'string', description: '次にやる日 YYYY-MM-DD。書かれていなければ空' },
        },
      },
    },
  },
} as const;

export function systemPrompt(today: string): string {
  return [
    'あなたは保険代理店の営業記録の係です。営業が LINE に書いた報告を、顧客ごとに分けます。',
    `今日は ${withWeekday(today)} です。「来週火曜」「15日」などは、今日から見た日付（YYYY-MM-DD）に直します。`,
    '「15日」のように月が無いときは、今日以降で一番近いその日にします。',
    '日付が書かれていない、または決められないときは nextDate を空にします。推測で日付を作りません。',
    '顧客名は会社名か人の名前だけにします（「の総務の方」「の奥様」などは付けず、did に書きます）。',
    '1通に複数の顧客があれば、顧客ごとに分けます。顧客が読み取れなければ entries を空にします。',
    '書かれていないことを足しません。',
    '顧客や家族の健康の情報（病気・けが・通院・妊娠や出産・心の状態・介護の状態・検査の結果など）が書かれていたら health を true にします。保険の商品名（がん保険・医療保険・介護保険など）や手続きの名前（告知書・保障の診断など）だけなら false です。健康の情報は entries に書き写しません。',
    'did（やったこと）は今回やったこと、next（次にやること）はこれからやることを、用件（保険の種類など）も含めて短く書きます。',
    '',
    '例（今日が 2026-12-05（土）のとき）:',
    '文「田中様宅訪問。自動車保険の更新を案内、来週火曜に見積を持参」',
    '→ {"health":false,"entries":[{"customer":"田中様","did":"自動車保険の更新を案内","next":"見積を持参","nextDate":"2026-12-08"}]}',
    '文「佐藤商店と鈴木様に電話。佐藤商店は火災保険の見直しで15日に訪問、鈴木様は不在で折り返し待ち」',
    '→ {"health":false,"entries":[{"customer":"佐藤商店","did":"電話","next":"訪問（火災保険の見直し）","nextDate":"2026-12-15"},{"customer":"鈴木様","did":"電話・不在","next":"折り返し待ち","nextDate":""}]}',
    '文「山田様、医療保険の契約完了。書類は月曜に郵送済み」',
    '→ {"health":false,"entries":[{"customer":"山田様","did":"医療保険の契約完了・書類郵送済み","next":"","nextDate":""}]}',
  ].join('\n');
}

/** Claude（Haiku）で分ける。 */
export class ClaudeParser implements Parser {
  constructor(private client: Pick<Anthropic, 'messages'>, private model: string = CONFIG.model) {}

  async parse(text: string, today: string): Promise<ParseResult> {
    const res = await this.client.messages.create({
      model: this.model,
      max_tokens: 4096, // 1日分をまとめて送るので、顧客が多くても切れない量
      system: systemPrompt(today),
      messages: [{ role: 'user', content: text }],
      output_config: { format: { type: 'json_schema', schema: SCHEMA } },
    });
    const block = res.content.find((b) => b.type === 'text');
    if (!block || block.type !== 'text') throw new Error('AI の返事に本文がありません');
    return toResult(JSON.parse(block.text));
  }
}

/** AI の返事を形どおりに読む。health が真偽でなければ、安全側（健康の情報あり）に倒す。 */
export function toResult(data: unknown): ParseResult {
  const d = (data ?? {}) as { entries?: unknown; health?: unknown };
  return {
    entries: Array.isArray(d.entries) ? (d.entries as RawEntry[]) : [],
    health: d.health !== false,
  };
}

/**
 * AI の結果をそのまま信じず、形を確かめて状態を決める。
 * - 次にやることが無い → 済
 * - 次にやることがあり、日付が正しい → 未
 * - 次にやることがあるのに日付が無い・おかしい → 要確認
 */
export function checkEntries(raw: RawEntry[], today: string): Entry[] {
  const out: Entry[] = [];
  for (const r of raw) {
    const customer = String(r?.customer ?? '').trim();
    if (!customer) continue;
    const did = String(r?.did ?? '').trim();
    const next = String(r?.next ?? '').trim();
    let nextDate = String(r?.nextDate ?? '').trim();
    let note = '';
    if (nextDate && (!isValidIsoDate(nextDate) || isImplausible(nextDate, today))) {
      note = `日付「${nextDate}」が読み取れませんでした`;
      nextDate = '';
    }
    let status: Status;
    if (!next) {
      status = '済';
      if (nextDate) nextDate = '';
    } else if (!nextDate) {
      status = '要確認';
      note ||= '次にやる日が書かれていません';
    } else {
      status = '未';
    }
    out.push({ customer, did, next, nextDate, status, note });
  }
  return out;
}
