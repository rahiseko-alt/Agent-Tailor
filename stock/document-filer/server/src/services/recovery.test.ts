import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { JournalMove } from './journal.js';

// データ置き場を一時フォルダに向けてから読み込む（本物のデータを触らない）。
const dir = mkdtempSync(join(tmpdir(), 'document-filer-recovery-'));
process.env.DOCUMENT_FILER_DATA_DIR = dir;

const {
  buildPlan, executePlan, filedDir, inboxDir, moveFileExclusive,
} = await import('./filer.js');
const { journalPath, writeJournal } = await import('./journal.js');
const { recoverInterruptedFiling } = await import('./recovery.js');
const { loadStore, saveStore } = await import('../lib/store.js');
const { DEFAULT_RULES } = await import('../config.js');

const FILE_NAME = '請求書_株式会社アオゾラショウテン_20261203.pdf';

function putInbox(name: string): void {
  mkdirSync(inboxDir, { recursive: true });
  writeFileSync(join(inboxDir, name), 'dummy', 'utf-8');
}

// 見本ファイル1件分の「移動の計画」を作る（plan の ready な行から組み立てる）。
function plannedMove(fileName: string): JournalMove {
  const [item] = buildPlan(DEFAULT_RULES, [fileName]);
  if (item.status !== 'ready' || !item.newName || !item.destinationFolder) {
    throw new Error('plan was not ready');
  }
  return {
    fileName,
    from: join(inboxDir, fileName),
    to: join(filedDir, item.destinationFolder, item.newName),
    newName: item.newName,
    destination: `${item.destinationFolder}/${item.newName}`,
    executedAt: '2026-12-04T00:00:00.000Z',
  };
}

describe('recoverInterruptedFiling', () => {
  it('records a file that was moved but not yet recorded in the ledger', () => {
    putInbox(FILE_NAME);
    const move = plannedMove(FILE_NAME);
    // 強制終了の再現: ジャーナルを残し、ファイルだけ移動して台帳には残さない。
    writeJournal([move]);
    mkdirSync(join(filedDir, '2026-12', '請求書'), { recursive: true });
    moveFileExclusive(move.from, move.to);

    const result = recoverInterruptedFiling();

    expect(result.hadJournal).toBe(true);
    expect(result.recovered).toHaveLength(1);
    expect(result.recovered[0].originalName).toBe(FILE_NAME);
    expect(result.recovered[0].destination).toBe(move.destination);
    expect(result.notices).toHaveLength(0);
    // 台帳へ記録し直され、ジャーナルは消えている。ファイルは仕分け先にある。
    const store = loadStore();
    expect(store.ledger.some((e) => e.originalName === FILE_NAME)).toBe(true);
    expect(existsSync(journalPath)).toBe(false);
    expect(existsSync(move.to)).toBe(true);
  });

  it('leaves a file that had not been moved yet in the inbox', () => {
    const name = '領収書_みなとこうぼう_2026-12-01.pdf';
    putInbox(name);
    const move = plannedMove(name);
    // 移動を始める前に止まった状態: ジャーナルだけが残っている。
    writeJournal([move]);

    const result = recoverInterruptedFiling();

    expect(result.hadJournal).toBe(true);
    expect(result.recovered).toHaveLength(0);
    expect(result.notices).toHaveLength(0);
    expect(existsSync(join(inboxDir, name))).toBe(true);
    expect(existsSync(journalPath)).toBe(false);
  });

  it('flags review when the file exists in both the inbox and the destination', () => {
    const name = '見積書_さくらじゅく_2026-11-28.pdf';
    putInbox(name);
    const move = plannedMove(name);
    // 移動の途中で止まった状態: 両方にファイルがある。
    mkdirSync(join(filedDir, '2026-11', '見積書'), { recursive: true });
    writeFileSync(move.to, 'partial copy', 'utf-8');
    writeJournal([move]);

    const result = recoverInterruptedFiling();

    expect(result.recovered).toHaveLength(0);
    expect(result.notices).toHaveLength(1);
    expect(result.notices[0].fileName).toBe(name);
    // ファイルには触らない。
    expect(existsSync(join(inboxDir, name))).toBe(true);
    expect(existsSync(move.to)).toBe(true);
  });

  it('flags review and keeps the journal when it is corrupt', () => {
    writeFileSync(journalPath, '{ this is not json', 'utf-8');

    const result = recoverInterruptedFiling();

    expect(result.hadJournal).toBe(true);
    expect(result.recovered).toHaveLength(0);
    expect(result.notices).toHaveLength(1);
    expect(existsSync(journalPath)).toBe(true);
  });
});

describe('executePlan journaling', () => {
  it('writes the journal (0600) before moving and removes it after completion', () => {
    const name = '請求書_かもめいんさつ_20261203.pdf';
    putInbox(name);
    let journalMode = 0;
    let journalMoves = 0;

    const { result } = executePlan(DEFAULT_RULES, [name], (entries) => {
      // 台帳保存の時点では、ジャーナルがまだ残っているはず。
      journalMode = statSync(journalPath).mode & 0o777;
      const raw = JSON.parse(readFileSync(journalPath, 'utf-8')) as { moves: unknown[] };
      journalMoves = raw.moves.length;
      const store = loadStore();
      store.ledger = [...entries, ...store.ledger];
      saveStore(store);
    });

    expect(result.movedCount).toBe(1);
    expect(journalMoves).toBe(1);
    expect(journalMode).toBe(0o600);
    // 完了後はジャーナルが残らない。
    expect(existsSync(journalPath)).toBe(false);
  });
});
