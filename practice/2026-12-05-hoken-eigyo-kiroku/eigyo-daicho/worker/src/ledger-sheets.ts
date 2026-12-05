import { GoogleSpreadsheet } from 'google-spreadsheet';
import { SHEET } from './config';
import type { Ledger, Member, Row } from './ledger';

/**
 * 台帳（Google スプレッドシート）を google-spreadsheet（MIT）で読み書きする。
 * 列の名前は config.ts の SHEET にまとめてある。書くときは RAW（数式として動かさない）で書く。
 */

/** google-spreadsheet の行のうち、ここで使う部分。 */
export interface SheetRow {
  get(header: string): unknown;
  set(header: string, value: string): void;
  save(opts: { raw: boolean }): Promise<void>;
}
export interface SheetLike {
  getRows(): Promise<SheetRow[]>;
  addRows(rows: Record<string, string>[], opts: { raw: boolean }): Promise<unknown>;
}
export type OpenSheet = (title: string, headers: readonly string[]) => Promise<SheetLike>;

/** 本番: スプレッドシートを開く。シートが無ければ見出しつきで作る。 */
export function openSpreadsheet(spreadsheetId: string, token: () => Promise<string>): OpenSheet {
  let doc: GoogleSpreadsheet | null = null;
  return async (title, headers) => {
    if (!doc) {
      doc = new GoogleSpreadsheet(spreadsheetId, { token: await token() });
      await doc.loadInfo();
    }
    const sheet = doc.sheetsByTitle[title] ?? (await doc.addSheet({ title, headerValues: [...headers] }));
    return sheet as unknown as SheetLike;
  };
}

const text = (v: unknown) => (v === undefined || v === null ? '' : String(v));
const C = SHEET.recordColumns;

/** 社長が表で手で直すと日付は「2026/12/10」の形で読み返される。「2026年12月10日」の形も含め、台帳の決まり（YYYY-MM-DD）にそろえる。 */
export function toIsoDate(v: string): string {
  const m = v.trim().match(/^(\d{4})[/.\-年](\d{1,2})[/.\-月](\d{1,2})日?$/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : v;
}

export function toRow(r: SheetRow): Row {
  return {
    id: text(r.get(C.id)),
    at: text(r.get(C.at)),
    member: text(r.get(C.member)),
    customer: text(r.get(C.customer)),
    did: text(r.get(C.did)),
    next: text(r.get(C.next)),
    nextDate: toIsoDate(text(r.get(C.nextDate))),
    status: text(r.get(C.status)) as Row['status'],
    text: text(r.get(C.text)),
    userId: text(r.get(C.userId)),
    closed: text(r.get(C.closed)),
  };
}

function fromRow(r: Row): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(C) as (keyof typeof C)[]) out[C[k]] = r[k];
  return out;
}

export class SheetsLedger implements Ledger {
  constructor(private open: OpenSheet) {}

  private records() {
    return this.open(SHEET.records, Object.values(C));
  }

  async members(): Promise<Member[]> {
    const M = SHEET.memberColumns;
    const sheet = await this.open(SHEET.members, Object.values(M));
    return (await sheet.getRows())
      .map((r) => ({ userId: text(r.get(M.userId)).trim(), name: text(r.get(M.name)).trim(), flag: text(r.get(M.active)).trim() }))
      .filter((m) => m.userId)
      .map((m) => ({ userId: m.userId, name: m.name, active: (SHEET.activeValues as readonly string[]).includes(m.flag) }));
  }

  async rows(): Promise<Row[]> {
    return (await (await this.records()).getRows()).map(toRow);
  }

  async append(rows: Row[], closeIds: string[]): Promise<number> {
    const sheet = await this.records();
    const existing = await sheet.getRows();
    const have = new Set(existing.map((r) => text(r.get(C.id))));
    if (rows.some((r) => have.has(r.id))) return 0; // 同じ知らせが二度届いた
    for (const r of existing) {
      if (closeIds.includes(text(r.get(C.id))) && text(r.get(C.status)) !== '取消') {
        r.set(C.status, '済');
        await r.save({ raw: true }); // 設定を渡さないと行全体を USER_ENTERED で書き直し、元の文が数式として動く
      }
    }
    await sheet.addRows(rows.map(fromRow), { raw: true });
    return rows.length;
  }

  async undoLast(userId: string): Promise<Row[]> {
    const sheet = await this.records();
    const all = await sheet.getRows();
    const mine = all.filter((r) => text(r.get(C.userId)) === userId && text(r.get(C.status)) !== '取消');
    if (!mine.length) return [];
    const msg = text(mine[mine.length - 1].get(C.id)).split('-')[0];
    const target = mine.filter((r) => text(r.get(C.id)).split('-')[0] === msg);
    const undone = target.map(toRow);
    const reopen = new Set(undone.flatMap((r) => (r.closed ? r.closed.split(',') : [])));
    for (const r of target) {
      r.set(C.status, '取消');
      await r.save({ raw: true });
    }
    for (const r of all) {
      if (!reopen.has(text(r.get(C.id)))) continue;
      const row = toRow(r);
      r.set(C.status, row.nextDate ? '未' : row.next ? '要確認' : '済');
      await r.save({ raw: true });
    }
    return undone;
  }
}
