import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { LedgerEntry } from '@document-filer/shared';
import { loadStore, saveStore } from '../lib/store.js';
import { clearJournal, journalPath, readJournal } from './journal.js';

export interface RecoveryNotice {
  fileName: string;
  message: string;
}

export interface RecoveryResult {
  // 前回の中断した実行があった（ジャーナルが残っていた）かどうか。
  hadJournal: boolean;
  // 台帳へ記録し直した分。
  recovered: LedgerEntry[];
  // 自動では直さず、利用者に知らせる「要確認」。
  notices: RecoveryNotice[];
}

let lastRecovery: RecoveryResult | null = null;

// 直近の起動時復旧の結果（画面の「要確認」表示に使う）。
export function getLastRecovery(): RecoveryResult | null {
  return lastRecovery;
}

// 起動時に1回呼ぶ。前回の仕分けが途中で終わっていたら（ジャーナルが
// 残っていたら）、実際のファイルと台帳を照合して安全側に復旧する。
// - 移動済みで台帳に無い → 台帳へ記録し直す（ファイルは既に正しい場所）
// - 移動前のまま（受け取りフォルダに残っている） → 何もしない
// - 移動元と移動先の両方にある／両方ない／台帳と食い違う → ファイルには
//   触らず「要確認」としてログと画面で知らせる
export function recoverInterruptedFiling(): RecoveryResult {
  const read = readJournal();
  if (read.status === 'none') {
    lastRecovery = { hadJournal: false, recovered: [], notices: [] };
    return lastRecovery;
  }
  if (read.status === 'corrupt') {
    // 壊れたジャーナルは消さずに残し、利用者に確認してもらう。
    console.error('[recovery] 前回の仕分けの実行記録（ジャーナル）が壊れていて読み取れませんでした:', journalPath);
    lastRecovery = {
      hadJournal: true,
      recovered: [],
      notices: [{
        fileName: 'filing-journal.json',
        message: '前回の仕分けの実行記録が壊れていて読み取れませんでした。受け取りフォルダと保存フォルダの内容を確認してください',
      }],
    };
    return lastRecovery;
  }

  const store = loadStore();
  const recovered: LedgerEntry[] = [];
  const notices: RecoveryNotice[] = [];
  for (const move of read.journal.moves) {
    const inLedger = store.ledger.some(
      (entry) => entry.originalName === move.fileName && entry.destination === move.destination,
    );
    const atDest = existsSync(move.to);
    const atSrc = existsSync(move.from);
    if (inLedger && atDest && !atSrc) {
      // 正常に終わっていた分。何もしない。
      continue;
    }
    if (!inLedger && atDest && !atSrc) {
      // ファイルは移動済みだが、台帳に残す前に止まった分。
      recovered.push({
        id: randomUUID(),
        originalName: move.fileName,
        newName: move.newName,
        destination: move.destination,
        executedAt: move.executedAt,
      });
      continue;
    }
    if (!inLedger && atSrc && !atDest) {
      // 移動を始める前に止まった分。受け取りフォルダに残っている。
      continue;
    }
    let message: string;
    if (atSrc && atDest) {
      message = '移動元と仕分け先の両方にファイルがあります。内容を確認してください';
    } else if (!atSrc && !atDest) {
      message = '移動元にも仕分け先にもファイルが見つかりません';
    } else {
      message = '台帳の記録とファイルの場所が合いません。内容を確認してください';
    }
    notices.push({ fileName: move.fileName, message });
  }

  if (recovered.length > 0) {
    store.ledger = [...recovered, ...store.ledger];
    saveStore(store);
    console.log(`[recovery] 前回の仕分けで台帳に残らなかった ${recovered.length} 件を、台帳へ記録し直しました`);
  }
  for (const notice of notices) {
    console.error(`[recovery] 要確認: ${notice.fileName}: ${notice.message}`);
  }
  clearJournal();
  lastRecovery = { hadJournal: true, recovered, notices };
  return lastRecovery;
}
