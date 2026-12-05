import { CONFIG } from './config';
import { nowLocal, shortDate, todayLocal } from './dates';
import type { Ledger, Row } from './ledger';
import { checkEntries, type Parser } from './parse';
import { clip, detectIntent, findHealthWords, normalizeName } from './text';

export interface Deps {
  ledger: Ledger;
  parser: Parser;
  now: () => Date;
}

export interface Incoming {
  userId: string;
  messageId: string;
  text: string;
}

export const HELP = [
  '【使い方】',
  '・報告: 1日の終わりに、その日の LINE のやり取りを見直し、顧客ごとの結果と次にやることをまとめて1通で送ります。',
  '　例「田中様宅訪問。自動車保険の更新を案内、来週火曜に見積を持参。佐藤商店に電話、15日に訪問」',
  '・顧客を引く: 「田中様は？」',
  '・期限切れの予定: 「期限切れ」',
  '・自分の最後の記録を取り消す: 「取り消し」',
  '※病気・通院など健康のことは書かないでください。',
].join('\n');

const live = (r: Row) => r.status !== '取消';

/** 1通の文に返事の文を返す。台帳への書き込みもここで行う。 */
export async function handleText(msg: Incoming, deps: Deps): Promise<string> {
  const members = await deps.ledger.members();
  const me = members.find((m) => m.userId === msg.userId && m.active);
  if (!me) {
    return `この LINE は営業の名簿に登録されていません。管理する方に、次の番号を伝えてください。\n${msg.userId}`;
  }
  const intent = detectIntent(msg.text);
  switch (intent.kind) {
    case 'help':
      return HELP;
    case 'overdue':
      return overdueText(await deps.ledger.rows(), todayLocal(deps.now()));
    case 'lookup':
      return lookupText(await deps.ledger.rows(), intent.name);
    case 'undo': {
      const undone = await deps.ledger.undoLast(msg.userId);
      if (!undone.length) return '取り消せる記録がありません。';
      return `取り消しました。\n${undone.map((r) => `・${r.customer}: ${r.did || '（やったことなし）'}`).join('\n')}`;
    }
    case 'report':
      return report(msg, me.name, deps);
  }
}

async function report(msg: Incoming, memberName: string, deps: Deps): Promise<string> {
  const health = findHealthWords(msg.text);
  if (health.length) {
    return `記録していません。健康のこと（${health.join('・')}）は台帳に残せない決まりです。その部分を外して、もう一度送ってください。`;
  }
  const all = await deps.ledger.rows();
  if (all.some((r) => r.id.startsWith(`${msg.messageId}-`))) return 'この報告は記録済みです。';
  const today = todayLocal(deps.now());
  let entries;
  try {
    const parsed = await deps.parser.parse(msg.text, today);
    if (parsed.health) {
      return '記録していません。健康のことが書かれているようです。台帳に残せない決まりなので、その部分を外して、もう一度送ってください。（保険の商品名だけなら、言い方を変えて送ってください）';
    }
    entries = checkEntries(parsed.entries, today);
  } catch {
    return 'いま読み取りができませんでした。少し待ってから、同じ文をもう一度送ってください。（記録していません）';
  }
  if (!entries.length) {
    return `顧客の名前が読み取れなかったので、記録していません。顧客名を入れて送ってください。\n例「田中様宅訪問。来週火曜に見積を持参」\n使い方は「使い方」と送ってください。`;
  }
  const existing = all.filter(live);
  const at = nowLocal(deps.now()); // 日本時間で残す（朝9時前の報告が前日にならない）
  const closeIds: string[] = [];
  const rows: Row[] = entries.map((e, i) => {
    const key = normalizeName(e.customer);
    // 閉じるのは自分の予定だけ（直せるのは自分の分だけ、の決まり）。
    const close = existing
      .filter((r) => r.userId === msg.userId && normalizeName(r.customer) === key && (r.status === '未' || r.status === '要確認'))
      .map((r) => r.id);
    closeIds.push(...close);
    return {
      id: `${msg.messageId}-${i + 1}`,
      at,
      member: memberName,
      customer: e.customer,
      did: e.did,
      next: e.next,
      nextDate: e.nextDate,
      status: e.status,
      text: msg.text,
      userId: msg.userId,
      closed: close.join(','),
    };
  });
  const added = await deps.ledger.append(rows, [...new Set(closeIds)]);
  if (added === 0) return 'この報告は記録済みです。';
  const lines = entries.map((e) => {
    const next = e.next ? `${e.nextDate ? shortDate(e.nextDate) + ' ' : ''}${e.next}` : 'なし（完了）';
    const warn = e.status === '要確認' ? `\n　⚠要確認: ${e.note}` : '';
    return `・${e.customer}\n　やったこと: ${e.did || '—'}\n　次: ${next}${warn}`;
  });
  return clip(`記録しました。\n${lines.join('\n')}\n違っていたら「取り消し」と送ってください。`);
}

export function lookupText(rows: Row[], name: string): string {
  const key = normalizeName(name);
  if (!key) return '顧客名を入れてください。例「田中様は？」';
  const hit = rows.filter(live).filter((r) => normalizeName(r.customer).includes(key));
  if (!hit.length) return `「${name}」の記録はありません。`;
  const names = [...new Set(hit.map((r) => r.customer))];
  const byKey = new Map<string, Row[]>();
  for (const r of hit) {
    const k = normalizeName(r.customer);
    byKey.set(k, [...(byKey.get(k) ?? []), r]);
  }
  const blocks = [...byKey.values()].map((list) => {
    const sorted = [...list].sort((a, b) => b.at.localeCompare(a.at));
    const open = sorted.filter((r) => r.status === '未' || r.status === '要確認');
    const plan = open.length
      ? open.map((o) => `${o.nextDate ? shortDate(o.nextDate) : '日付未定（要確認）'} ${o.next}（担当 ${o.member}）`).join('\n　')
      : 'なし';
    const head = `■${sorted[0].customer}\n今の予定: ${plan}`;
    const hist = sorted
      .slice(0, CONFIG.maxHistoryItems)
      .map((r) => `${r.at.slice(5, 10).replace('-', '/')} ${r.member}: ${r.did || '—'}${r.next ? ` → ${r.next}` : ''}`);
    const more = sorted.length > CONFIG.maxHistoryItems ? `\n（ほか${sorted.length - CONFIG.maxHistoryItems}件は台帳で）` : '';
    return `${head}\n経緯（新しい順）:\n${hist.join('\n')}${more}`;
  });
  const prefix = names.length > 1 ? `${names.length}人が当たりました。\n` : '';
  return clip(prefix + blocks.join('\n\n'));
}

export function overdueText(rows: Row[], today: string): string {
  const open = rows.filter((r) => r.status === '未' || r.status === '要確認');
  const late = open.filter((r) => r.status === '未' && r.nextDate && r.nextDate < today).sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  const unknown = open.filter((r) => r.status === '要確認');
  if (!late.length && !unknown.length) return '期限切れの予定はありません。';
  const out: string[] = [];
  if (late.length) {
    out.push(`【期限切れ ${late.length}件】`);
    out.push(...late.slice(0, CONFIG.maxListItems).map((r) => `・${shortDate(r.nextDate)} ${r.customer}: ${r.next}（${r.member}）`));
    if (late.length > CONFIG.maxListItems) out.push(`（ほか${late.length - CONFIG.maxListItems}件は台帳で）`);
  }
  if (unknown.length) {
    out.push(`【日付が決まっていない予定 ${unknown.length}件】`);
    out.push(...unknown.slice(0, CONFIG.maxListItems).map((r) => `・${r.customer}: ${r.next}（${r.member}）`));
    if (unknown.length > CONFIG.maxListItems) out.push(`（ほか${unknown.length - CONFIG.maxListItems}件は台帳で）`);
  }
  return clip(out.join('\n'));
}
