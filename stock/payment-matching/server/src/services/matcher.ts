import type {
  BankEntry, BankEntryMatch, MatchRunResult, MatchSummary, NameMapping, Receivable, ReceivableMatch,
} from '@payment-matching/shared';
import { normalizeName } from './normalize.js';
import { MATCHING_TIME_BUDGET_MS, SUBSET_SEARCH_BUDGET } from '../config.js';

// 入金の集合から、合計がちょうど target になる組み合わせを探す。
// 月次の消込では件数が少ない前提だが、 pathological な入力でも
// 探索回数に上限を付けて止まらないようにする。あわせて照合全体の
// 制限時間（deadline）も見て、超えたら state.expired を立てて打ち切る。
function findSubset(
  pool: BankEntry[], target: number, deadline: number, state: { expired: boolean },
): BankEntry[] | null {
  const sorted = [...pool].sort(
    (a, b) => b.amount - a.amount || a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  );
  let budget = SUBSET_SEARCH_BUDGET;
  const dfs = (idx: number, rest: number, acc: BankEntry[]): BankEntry[] | null => {
    if (rest === 0) return acc;
    if (idx >= sorted.length || rest < 0 || budget-- <= 0) return null;
    if (Date.now() >= deadline) { state.expired = true; return null; }
    const withItem = dfs(idx + 1, rest - sorted[idx].amount, [...acc, sorted[idx]]);
    if (withItem) return withItem;
    return dfs(idx + 1, rest, acc);
  };
  return dfs(0, target, []);
}

export interface MatchingOptions {
  // 照合全体の時間予算（ミリ秒）。既定は config の MATCHING_TIME_BUDGET_MS。
  timeBudgetMs?: number;
}

interface Attributed { entry: BankEntry; viaMapping: boolean }

// 消込の判定本体。自動で確定するのは「名前が結び付き、金額がちょうど合う」
// ものだけ。それ以外は理由を付けて「要確認」に倒し、人が決める前提にする。
export function runMatching(
  bankEntries: BankEntry[],
  receivables: Receivable[],
  mappings: NameMapping[],
  options: MatchingOptions = {},
): MatchRunResult {
  const deadline = Date.now() + (options.timeBudgetMs ?? MATCHING_TIME_BUDGET_MS);
  const timeState = { expired: false };
  const receivableResults = new Map<string, ReceivableMatch>();
  const entryResults = new Map<string, BankEntryMatch>();

  // 名寄せ対応表（正規化した銀行名 → 取引先名）。
  const mappingByBank = new Map<string, string>();
  for (const m of mappings) mappingByBank.set(normalizeName(m.bankName), m.clientName);

  // 取引先（正規化名）ごとの売掛。
  const receivablesByClient = new Map<string, Receivable[]>();
  for (const r of receivables) {
    const key = normalizeName(r.clientName);
    const list = receivablesByClient.get(key) ?? [];
    list.push(r);
    receivablesByClient.set(key, list);
  }

  // 入金を取引先へ振り分ける。対応表があればそれを最優先にする。
  const poolByClient = new Map<string, Attributed[]>();
  const addToPool = (key: string, a: Attributed) => {
    const list = poolByClient.get(key) ?? [];
    list.push(a);
    poolByClient.set(key, list);
  };
  for (const entry of bankEntries) {
    const norm = normalizeName(entry.name);
    const mappedClient = mappingByBank.get(norm);
    if (mappedClient !== undefined) {
      addToPool(normalizeName(mappedClient), { entry, viaMapping: true });
      continue;
    }
    if (receivablesByClient.has(norm)) {
      addToPool(norm, { entry, viaMapping: false });
      continue;
    }
    entryResults.set(entry.id, {
      bankEntryId: entry.id, status: 'review',
      reason: '対応する取引先が見つかりませんでした。名寄せ対応表への登録を検討してください',
    });
  }

  const clientKeys = new Set([...receivablesByClient.keys(), ...poolByClient.keys()]);
  for (const key of clientKeys) {
    const clientReceivables = [...(receivablesByClient.get(key) ?? [])]
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
    let pool: Attributed[] = [...(poolByClient.get(key) ?? [])]
      .sort((a, b) => a.entry.date.localeCompare(b.entry.date) || a.entry.id.localeCompare(b.entry.id));

    // 対応表だけで結び付いた入金（売掛が無い相手）は要確認。
    if (clientReceivables.length === 0) {
      for (const a of pool) {
        entryResults.set(a.entry.id, {
          bankEntryId: a.entry.id, status: 'review', reason: '対応する請求がありませんでした',
        });
      }
      continue;
    }

    const remaining = [...clientReceivables];

    // 1) 金額がちょうど合う1件同士。同額の請求が複数あって入金が足りない
    //    ときは、どの請求への入金か決められないので要確認にする。
    for (const amount of new Set(remaining.map((r) => r.amount))) {
      const sameReceivables = remaining.filter((r) => r.amount === amount);
      const sameEntries = pool.filter((a) => a.entry.amount === amount);
      if (sameEntries.length === 0 || sameReceivables.length === 0) continue;
      if (sameEntries.length >= sameReceivables.length) {
        for (let i = 0; i < sameReceivables.length; i += 1) {
          const r = sameReceivables[i];
          const a = sameEntries[i];
          receivableResults.set(r.id, {
            receivableId: r.id, status: 'matched', bankEntryIds: [a.entry.id],
            ...(a.viaMapping ? { viaMapping: true } : {}),
          });
          entryResults.set(a.entry.id, { bankEntryId: a.entry.id, status: 'used', receivableId: r.id });
          remaining.splice(remaining.indexOf(r), 1);
          pool.splice(pool.indexOf(a), 1);
        }
      } else {
        const reason = '同じ金額の請求が複数あり、どの請求への入金か自動で決められません';
        for (const r of sameReceivables) {
          receivableResults.set(r.id, {
            receivableId: r.id, status: 'review',
            bankEntryIds: sameEntries.map((a) => a.entry.id), reason,
          });
          remaining.splice(remaining.indexOf(r), 1);
        }
        for (const a of sameEntries) {
          entryResults.set(a.entry.id, { bankEntryId: a.entry.id, status: 'review', reason });
          pool.splice(pool.indexOf(a), 1);
        }
      }
    }

    // 2) 分割入金: 複数の入金の合計が請求金額と一致すれば消込にする。
    //    照合全体の時間予算を超えた分は、自動で確定せず「要確認（時間切れ）」
    //    として理由付きで出す。
    for (const r of [...remaining]) {
      if (pool.length < 2) break;
      if (timeState.expired || Date.now() >= deadline) {
        timeState.expired = true;
        receivableResults.set(r.id, {
          receivableId: r.id, status: 'review',
          bankEntryIds: pool.map((a) => a.entry.id),
          reason: '照合の制限時間を超えたため、自動で確定できませんでした（時間切れ）',
        });
        remaining.splice(remaining.indexOf(r), 1);
        continue;
      }
      const subset = findSubset(pool.map((a) => a.entry), r.amount, deadline, timeState);
      if (timeState.expired) {
        receivableResults.set(r.id, {
          receivableId: r.id, status: 'review',
          bankEntryIds: pool.map((a) => a.entry.id),
          reason: '照合の制限時間を超えたため、自動で確定できませんでした（時間切れ）',
        });
        remaining.splice(remaining.indexOf(r), 1);
        continue;
      }
      if (subset && subset.length >= 2) {
        const ids = new Set(subset.map((e) => e.id));
        const used = pool.filter((a) => ids.has(a.entry.id));
        receivableResults.set(r.id, {
          receivableId: r.id, status: 'matched', bankEntryIds: subset.map((e) => e.id),
          ...(used.some((a) => a.viaMapping) ? { viaMapping: true } : {}),
        });
        for (const a of used) {
          entryResults.set(a.entry.id, { bankEntryId: a.entry.id, status: 'used', receivableId: r.id });
        }
        pool = pool.filter((a) => !ids.has(a.entry.id));
        remaining.splice(remaining.indexOf(r), 1);
      }
    }

    // 3) 残り: 入金があるのに金額が合わなければ要確認、無ければ未消込。
    for (const r of remaining) {
      if (pool.length > 0) {
        const sum = pool.reduce((s, a) => s + a.entry.amount, 0);
        receivableResults.set(r.id, {
          receivableId: r.id, status: 'review',
          bankEntryIds: pool.map((a) => a.entry.id),
          reason: '入金はありますが、金額が請求金額と一致しません',
          difference: sum - r.amount,
        });
      } else {
        receivableResults.set(r.id, { receivableId: r.id, status: 'unpaid', bankEntryIds: [] });
      }
    }

    // 使い残した入金も、黙って余らせず理由付きで要確認にする。
    const allMatched = clientReceivables.every((r) => receivableResults.get(r.id)?.status === 'matched');
    for (const a of pool) {
      if (entryResults.has(a.entry.id)) continue;
      entryResults.set(a.entry.id, {
        bankEntryId: a.entry.id, status: 'review',
        reason: allMatched
          ? '対応する請求が残っていません（入金が余っています）'
          : 'どの請求とも金額が一致しませんでした',
      });
    }
  }

  for (const e of bankEntries) {
    if (!entryResults.has(e.id)) entryResults.set(e.id, { bankEntryId: e.id, status: 'unused' });
  }
  for (const r of receivables) {
    if (!receivableResults.has(r.id)) {
      receivableResults.set(r.id, { receivableId: r.id, status: 'unpaid', bankEntryIds: [] });
    }
  }

  const rList = receivables.map((r) => receivableResults.get(r.id) as ReceivableMatch);
  const eList = bankEntries.map((e) => entryResults.get(e.id) as BankEntryMatch);
  const amountOf = new Map(receivables.map((r) => [r.id, r.amount]));
  const sumBy = (status: string) => rList
    .filter((r) => r.status === status)
    .reduce((s, r) => s + (amountOf.get(r.receivableId) ?? 0), 0);
  const summary: MatchSummary = {
    receivableCount: receivables.length,
    matchedCount: rList.filter((r) => r.status === 'matched').length,
    unpaidCount: rList.filter((r) => r.status === 'unpaid').length,
    reviewCount: rList.filter((r) => r.status === 'review').length,
    matchedAmount: sumBy('matched'),
    unpaidAmount: sumBy('unpaid'),
    reviewAmount: sumBy('review'),
    bankEntryCount: bankEntries.length,
    usedEntryCount: eList.filter((e) => e.status === 'used').length,
    unusedEntryCount: eList.filter((e) => e.status !== 'used').length,
  };
  return { receivables: rList, bankEntries: eList, summary };
}
