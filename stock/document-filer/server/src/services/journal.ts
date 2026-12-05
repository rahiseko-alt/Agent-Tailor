import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir } from '../lib/paths.js';
import { ensurePrivateDir, writePrivateFile } from '../lib/file-perms.js';

// 仕分け実行の記録（ジャーナル）。ファイルの移動を始める前に「どの
// ファイルをどこへ移すか」をここへ書いておき、移動と台帳保存が
// すべて終わったら消す。アプリが途中で強制終了してジャーナルが
// 残っていたら、次回起動時に recovery.ts が実際のファイルと台帳を
// 照合して復旧する。顧客のファイル名が入るため権限は 0600 に絞る。
export const journalPath = join(dataDir, 'filing-journal.json');

export interface JournalMove {
  // 受け取りフォルダでの元の名前。
  fileName: string;
  // 移動元の絶対パス。
  from: string;
  // 移動先の絶対パス。
  to: string;
  // 移動後の名前。
  newName: string;
  // 台帳の destination と同じ相対表記。
  destination: string;
  // 実行日時（台帳へ記録し直すときにそのまま使う）。
  executedAt: string;
}

export interface FilingJournal {
  startedAt: string;
  moves: JournalMove[];
}

export function writeJournal(moves: JournalMove[]): void {
  ensurePrivateDir(dataDir);
  const journal: FilingJournal = { startedAt: new Date().toISOString(), moves };
  writePrivateFile(journalPath, JSON.stringify(journal, null, 2));
}

export type JournalRead =
  | { status: 'none' }
  | { status: 'ok'; journal: FilingJournal }
  | { status: 'corrupt' };

export function readJournal(): JournalRead {
  if (!existsSync(journalPath)) return { status: 'none' };
  try {
    const parsed = JSON.parse(readFileSync(journalPath, 'utf-8')) as Partial<FilingJournal> | null;
    if (!parsed || !Array.isArray(parsed.moves)) return { status: 'corrupt' };
    return {
      status: 'ok',
      journal: {
        startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : '',
        moves: parsed.moves as JournalMove[],
      },
    };
  } catch {
    return { status: 'corrupt' };
  }
}

export function clearJournal(): void {
  try {
    unlinkSync(journalPath);
  } catch {
    // ジャーナルが無い・消せない場合は何もしない。
  }
}
