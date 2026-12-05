import type { Status } from './parse';

/** 台帳の1行（シート「記録」の列と同じ順）。 */
export interface Row {
  id: string; // 記録ID（LINE のメッセージ番号-連番）
  at: string; // 記録日時（ISO）
  member: string; // 担当の名前
  customer: string;
  did: string;
  next: string;
  nextDate: string;
  status: Status | '取消';
  text: string; // 元の文
  userId: string; // 送った人の LINE の番号
  closed: string; // この記録で「済」にした前の記録ID（カンマ区切り）
}

export interface Member {
  userId: string;
  name: string;
  active: boolean;
}

export interface Ledger {
  members(): Promise<Member[]>;
  rows(): Promise<Row[]>;
  /** 行を足し、closeIds の行を「済」にする。同じ記録IDが既にあれば何もしない。足した行数を返す。 */
  append(rows: Row[], closeIds: string[]): Promise<number>;
  /** その人の最後の送信分を「取消」にし、それが閉じた行を元に戻す。取り消した行を返す。 */
  undoLast(userId: string): Promise<Row[]>;
}
