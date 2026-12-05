import {
  existsSync, linkSync, lstatSync, readdirSync, renameSync, statSync, unlinkSync,
} from 'node:fs';
import { dirname, extname, join, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  ExecuteResult, ExecuteResultItem, FilingRule, LedgerEntry, PlanItem,
} from '@document-filer/shared';
import { FILED_DIR_NAME, INBOX_DIR_NAME, NAME_TEMPLATE } from '../config.js';
import { dataDir } from '../lib/paths.js';
import { chmodPrivateFile, ensurePrivateDir } from '../lib/file-perms.js';
import {
  isPlainFileName, realpathOf, resolveInside, sanitizeNameComponent,
} from './path-safety.js';
import { clearJournal, writeJournal, type JournalMove } from './journal.js';

export const inboxDir = join(dataDir, INBOX_DIR_NAME);
export const filedDir = join(dataDir, FILED_DIR_NAME);

export function ensureDataDirs(): void {
  ensurePrivateDir(inboxDir);
  ensurePrivateDir(filedDir);
}

// 受け取りフォルダ直下のファイル名だけを返す（フォルダや隠しファイルは除く）。
// シンボリックリンクのファイルも一覧には出すが、リンク先の検査は
// planOne / executePlan 側で行い、外を指すものは扱わない。
export function listInboxFiles(): string[] {
  ensureDataDirs();
  return readdirSync(inboxDir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.') && (entry.isFile() || entry.isSymbolicLink()))
    .filter((entry) => {
      try {
        return statSync(join(inboxDir, entry.name)).isFile();
      } catch {
        return false;
      }
    })
    .map((entry) => entry.name)
    .sort();
}

// path が base の実パスの中にあるか（シンボリックリンク解決後で判定する）。
function isRealInside(base: string, path: string): boolean {
  const baseReal = realpathOf(base);
  const targetReal = realpathOf(path);
  return targetReal === baseReal || targetReal.startsWith(baseReal + sep);
}

interface ParsedDate {
  iso: string; // YYYY-MM-DD
  ym: string; // YYYY-MM
  year: string; // YYYY
  matched: string;
}

function toIso(year: string, month: string, day: string): string | null {
  const m = Number(month);
  const d = Number(day);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// ファイル名から日付を読む。2026-12-03 / 20261203 / 2026年12月3日 に対応する。
export function parseDateFromName(name: string): ParsedDate | null {
  const patterns: { re: RegExp; build: (m: RegExpMatchArray) => string | null }[] = [
    { re: /(\d{4})-(\d{1,2})-(\d{1,2})/, build: (m) => toIso(m[1], m[2], m[3]) },
    { re: /(\d{4})年(\d{1,2})月(\d{1,2})日/, build: (m) => toIso(m[1], m[2], m[3]) },
    { re: /(\d{4})(\d{2})(\d{2})/, build: (m) => toIso(m[1], m[2], m[3]) },
  ];
  for (const { re, build } of patterns) {
    const m = name.match(re);
    if (m) {
      const iso = build(m);
      if (iso) return { iso, ym: iso.slice(0, 7), year: iso.slice(0, 4), matched: m[0] };
    }
  }
  return null;
}

// ファイル名から取引先名らしい文字列を取り出す。
// 日付と、当たった規則のキーワードを取り除き、区切りを詰めた残りを使う。
export function extractClientName(stem: string, dateMatched: string | null, keyword: string | null): string {
  let rest = stem;
  if (dateMatched) rest = rest.replace(dateMatched, '');
  if (keyword) rest = rest.replace(keyword, '');
  rest = rest
    .replaceAll(/[_\-\s　]+/g, '')
    .replaceAll(/^[・、,]+|[・、,]+$/g, '');
  return sanitizeNameComponent(rest);
}

function fillFolderPattern(pattern: string, values: { year: string; ym: string; docType: string; client: string }): string {
  return pattern
    .replaceAll('{年月}', values.ym)
    .replaceAll('{年}', values.year)
    .replaceAll('{種別}', sanitizeNameComponent(values.docType))
    .replaceAll('{取引先}', sanitizeNameComponent(values.client));
}

// 1ファイル分の仕分け案を作る。collisions は、同じバッチ内で先に同じ
// 行き先を取ったファイルがある場合に呼び出し側が渡す。
export function planOne(
  fileName: string,
  rules: FilingRule[],
  takenDestinations: Set<string>,
): PlanItem {
  // シンボリックリンクは、リンク先がどこであっても扱わない。
  // （一覧に出たファイルだけが対象。ディスクに無い名前では検査しない。）
  try {
    if (lstatSync(join(inboxDir, fileName)).isSymbolicLink()) {
      return { fileName, status: 'review', reason: 'シンボリックリンクは扱いません' };
    }
  } catch {
    // ファイルが無い場合は、ここでは判定しない。
  }
  const ext = extname(fileName);
  const stem = ext ? fileName.slice(0, -ext.length) : fileName;

  const rule = rules.find((r) => r.keywords.some((k) => k && stem.includes(k)));
  if (!rule) {
    return { fileName, status: 'review', reason: '当てはまる仕分け規則がありません' };
  }
  const matchedKeyword = rule.keywords.find((k) => k && stem.includes(k)) ?? null;

  const date = parseDateFromName(stem);
  if (!date) {
    return { fileName, status: 'review', reason: 'ファイル名から日付が読み取れません' };
  }

  const client = extractClientName(stem, date.matched, matchedKeyword);
  if (!client) {
    return { fileName, status: 'review', reason: 'ファイル名から取引先名が読み取れません' };
  }

  const newStem = NAME_TEMPLATE
    .replaceAll('{日付}', date.iso)
    .replaceAll('{取引先}', client)
    .replaceAll('{種別}', sanitizeNameComponent(rule.docType));
  const newName = `${newStem}${ext.toLowerCase()}`;

  const destinationFolder = fillFolderPattern(rule.folderPattern, {
    year: date.year, ym: date.ym, docType: rule.docType, client,
  });
  const destAbs = resolveInside(filedDir, `${destinationFolder}/${newName}`);
  if (!destAbs) {
    return { fileName, status: 'review', reason: '仕分け先のフォルダ名が不正です' };
  }
  // 仕分け先の途中にシンボリックリンクがあり、保存フォルダの外を指す
  // 場合は扱わない（文字列の検査だけでは見抜けないため実パスで確かめる）。
  if (!isRealInside(filedDir, destAbs)) {
    return { fileName, status: 'review', reason: '仕分け先が保存フォルダの外を指しています' };
  }
  const destKey = `${destinationFolder}/${newName}`;
  if (takenDestinations.has(destKey) || existsSync(destAbs)) {
    return {
      fileName, status: 'review', newName, destinationFolder,
      reason: '同名のファイルが仕分け先に既にあります（上書きしません）',
    };
  }
  return { fileName, status: 'ready', newName, destinationFolder };
}

// 受け取りフォルダの全ファイルについて仕分け案を作る。
export function buildPlan(rules: FilingRule[], files: string[] = listInboxFiles()): PlanItem[] {
  const taken = new Set<string>();
  return files.map((fileName) => {
    const item = planOne(fileName, rules, taken);
    if (item.status === 'ready' && item.newName && item.destinationFolder) {
      taken.add(`${item.destinationFolder}/${item.newName}`);
    }
    return item;
  });
}

export interface MovedFile {
  from: string;
  to: string;
}

// 排他的な移動: 移動先へハードリンクを作り（同名があれば linkSync が
// EEXIST で失敗するので、「存在確認 → 移動」の競合が起きない）、その後
// 移動元を消す。移動先を消す側の失敗では、作ったリンクを消して戻す。
export function moveFileExclusive(src: string, dest: string): void {
  linkSync(src, dest);
  try {
    unlinkSync(src);
  } catch (err) {
    try {
      unlinkSync(dest);
    } catch {
      // リンクを消すことにも失敗した場合は、元のエラーを優先する。
    }
    throw err;
  }
  chmodPrivateFile(dest);
}

// 台帳の保存に失敗したときの巻き戻し: 移動したファイルを元の場所へ戻す。
function rollbackMoves(moves: MovedFile[]): void {
  for (const move of [...moves].reverse()) {
    try {
      renameSync(move.to, move.from);
    } catch (err) {
      console.error('[filer] failed to roll back moved file:', move, err);
    }
  }
}

// プレビューで ready になったものだけを実際に移動し、台帳の行を返す。
// 実行の直前にもう一度案を作り直すので、プレビュー後に状況が変わって
// いても、上書きや規則外の移動は起きない。
// saveLedger が渡された場合は、移動後に台帳保存までを一体の処理とし、
// 保存に失敗したら移動したファイルをすべて元へ戻してエラーを投げる。
export function executePlan(
  rules: FilingRule[],
  requested: string[],
  saveLedger?: (entries: LedgerEntry[]) => void,
): { result: ExecuteResult; ledger: LedgerEntry[]; moves: MovedFile[] } {
  ensureDataDirs();
  const plan = buildPlan(rules);
  const byName = new Map(plan.map((p) => [p.fileName, p]));
  const results: ExecuteResultItem[] = [];
  const ledger: LedgerEntry[] = [];
  const moves: MovedFile[] = [];
  const executedAt = new Date().toISOString();
  // 強制終了時の復旧用ジャーナル。移動を始める前に行き先を書いておき、
  // 移動と台帳保存がすべて終わったら消す（recovery.ts が起動時に照合する）。
  const journalMoves: JournalMove[] = [];
  let journalStarted = false;

  for (const fileName of requested) {
    if (!isPlainFileName(fileName)) {
      results.push({ fileName, moved: false, reason: 'ファイル名が不正です' });
      continue;
    }
    const item = byName.get(fileName);
    if (!item) {
      results.push({ fileName, moved: false, reason: '受け取りフォルダにありません' });
      continue;
    }
    if (item.status !== 'ready' || !item.newName || !item.destinationFolder) {
      results.push({ fileName, moved: false, reason: item.reason ?? '要確認のため実行しません' });
      continue;
    }
    const src = resolveInside(inboxDir, fileName);
    const dest = resolveInside(filedDir, `${item.destinationFolder}/${item.newName}`);
    if (!src || !dest || !existsSync(src)) {
      results.push({ fileName, moved: false, reason: '移動元または移動先のパスが不正です' });
      continue;
    }
    // シンボリックリンクは扱わない。実パスでも移動元・移動先がそれぞれの
    // フォルダの中にあることを確かめる（リンク経由の外向き参照の防止）。
    let srcIsLink = false;
    try {
      srcIsLink = lstatSync(src).isSymbolicLink();
    } catch {
      srcIsLink = false;
    }
    if (srcIsLink) {
      results.push({ fileName, moved: false, reason: 'シンボリックリンクは扱いません' });
      continue;
    }
    if (!isRealInside(inboxDir, src)) {
      results.push({ fileName, moved: false, reason: '移動元が受け取りフォルダの外を指しています' });
      continue;
    }
    ensurePrivateDir(dirname(dest));
    if (!isRealInside(filedDir, dest)) {
      results.push({ fileName, moved: false, reason: '仕分け先が保存フォルダの外を指しています' });
      continue;
    }
    const destination = `${item.destinationFolder}/${item.newName}`;
    // このファイルの移動を始める前に、計画をジャーナルへ書く。
    journalMoves.push({
      fileName, from: src, to: dest, newName: item.newName, destination, executedAt,
    });
    writeJournal(journalMoves);
    journalStarted = true;
    try {
      moveFileExclusive(src, dest);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      results.push({
        fileName,
        moved: false,
        reason: code === 'EEXIST'
          ? '同名のファイルが仕分け先に既にあります（上書きしません）'
          : 'ファイルの移動に失敗しました',
      });
      continue;
    }
    moves.push({ from: src, to: dest });
    ledger.push({
      id: randomUUID(), originalName: fileName, newName: item.newName, destination, executedAt,
    });
    results.push({ fileName, moved: true, newName: item.newName, destination });
  }

  if (saveLedger && ledger.length > 0) {
    try {
      saveLedger(ledger);
    } catch (err) {
      // 台帳に残せない移動は無かったことにする。巻き戻しまで終われば
      // 状態は元どおりなので、ジャーナルも消してよい。
      rollbackMoves(moves);
      if (journalStarted) clearJournal();
      throw err;
    }
  }
  // 移動と台帳保存がすべて終わったので、ジャーナルは消す。
  if (journalStarted) clearJournal();

  return {
    result: {
      results,
      movedCount: results.filter((r) => r.moved).length,
      skippedCount: results.filter((r) => !r.moved).length,
    },
    ledger,
    moves,
  };
}
