import { SHEET } from './config';
import type { Member, Row } from './ledger';
import { SheetsLedger, toRow, type OpenSheet, type SheetLike, type SheetRow } from './ledger-sheets';

/**
 * 見本と自動テスト用の表（メモリに置く）。本番では使わない。
 * 本番と同じ SheetsLedger を通すので、台帳の決まりは1か所だけにある。
 * 書くたびに RAW かどうかを記録し、数式として動かす書き方をしていないか確かめられる。
 */
export class MemorySheet implements SheetLike {
  data: Record<string, string>[] = [];
  raws: boolean[] = [];
  async getRows(): Promise<SheetRow[]> {
    return this.data.map((d) => ({
      get: (h: string) => d[h],
      set: (h: string, v: string) => void (d[h] = v),
      save: async (opts: { raw: boolean }) => void this.raws.push(opts?.raw === true),
    }));
  }
  async addRows(rows: Record<string, string>[], opts: { raw: boolean }) {
    this.raws.push(opts?.raw === true);
    this.data.push(...rows.map((r) => ({ ...r })));
  }
}

/** メモリの表で動く台帳。list で今の行を読める。 */
export class MemorySheetsLedger extends SheetsLedger {
  readonly sheets: Record<string, MemorySheet>;
  constructor(memberList: Member[] = []) {
    const sheets: Record<string, MemorySheet> = { [SHEET.records]: new MemorySheet(), [SHEET.members]: new MemorySheet() };
    const M = SHEET.memberColumns;
    sheets[SHEET.members].data = memberList.map((m) => ({ [M.userId]: m.userId, [M.name]: m.name, [M.active]: m.active ? 'はい' : '' }));
    const open: OpenSheet = async (title) => sheets[title];
    super(open);
    this.sheets = sheets;
  }
  get list(): Row[] {
    return this.sheets[SHEET.records].data.map((d) => toRow({ get: (h) => d[h], set: () => {}, save: async () => {} }));
  }
}
