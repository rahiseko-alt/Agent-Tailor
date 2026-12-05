import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// データ置き場を一時フォルダに向けてから読み込む（本物のデータを触らない）。
const dir = mkdtempSync(join(tmpdir(), 'document-filer-'));
process.env.DOCUMENT_FILER_DATA_DIR = dir;

const { buildPlan, executePlan, filedDir, inboxDir, parseDateFromName } = await import('./filer.js');
const { DEFAULT_RULES } = await import('../config.js');

function putInbox(name: string): void {
  mkdirSync(inboxDir, { recursive: true });
  writeFileSync(join(inboxDir, name), 'dummy', 'utf-8');
}

describe('parseDateFromName', () => {
  it('reads YYYY-MM-DD', () => {
    expect(parseDateFromName('見積書_さくら_2026-11-28')?.iso).toBe('2026-11-28');
  });

  it('reads YYYYMMDD', () => {
    expect(parseDateFromName('請求書_20261203')?.iso).toBe('2026-12-03');
  });

  it('reads YYYY年M月D日', () => {
    expect(parseDateFromName('契約書_2026年11月15日')?.iso).toBe('2026-11-15');
  });

  it('returns null when there is no valid date', () => {
    expect(parseDateFromName('scan001')).toBeNull();
    expect(parseDateFromName('請求書_20261301')).toBeNull();
  });
});

describe('buildPlan', () => {
  it('builds a new name and destination from a matching rule', () => {
    const [item] = buildPlan(DEFAULT_RULES, ['請求書_株式会社アオゾラショウテン_20261203.pdf']);
    expect(item.status).toBe('ready');
    expect(item.newName).toBe('2026-12-03_株式会社アオゾラショウテン_請求書.pdf');
    expect(item.destinationFolder).toBe('2026-12/請求書');
  });

  it('marks files with no matching rule as review', () => {
    const [item] = buildPlan(DEFAULT_RULES, ['scan001.pdf']);
    expect(item.status).toBe('review');
    expect(item.reason).toContain('規則がありません');
  });

  it('marks files without a date as review', () => {
    const [item] = buildPlan(DEFAULT_RULES, ['請求書_かもめいんさつ.pdf']);
    expect(item.status).toBe('review');
    expect(item.reason).toContain('日付が読み取れません');
  });

  it('marks files without a client name as review', () => {
    const [item] = buildPlan(DEFAULT_RULES, ['請求書_20261203.pdf']);
    expect(item.status).toBe('review');
    expect(item.reason).toContain('取引先名が読み取れません');
  });

  it('marks the second of two files heading to the same destination as review', () => {
    const plan = buildPlan(DEFAULT_RULES, [
      '20261203_請求書_株式会社アオゾラショウテン.pdf',
      '請求書_株式会社アオゾラショウテン_20261203.pdf',
    ]);
    expect(plan[0].status).toBe('ready');
    expect(plan[1].status).toBe('review');
    expect(plan[1].reason).toContain('同名のファイル');
  });

  it('marks a file as review when the destination already has the same name', () => {
    const destDir = join(filedDir, '2026-12', '請求書');
    mkdirSync(destDir, { recursive: true });
    writeFileSync(join(destDir, '2026-12-03_株式会社アオゾラショウテン_請求書.pdf'), 'existing', 'utf-8');
    const [item] = buildPlan(DEFAULT_RULES, ['請求書_株式会社アオゾラショウテン_20261203.pdf']);
    expect(item.status).toBe('review');
    expect(item.reason).toContain('同名のファイル');
  });
});

describe('executePlan', () => {
  it('moves ready files and returns ledger entries, leaving review files in place', () => {
    putInbox('領収書_みなとこうぼう_2026-12-01.pdf');
    putInbox('scan999.pdf');
    const { result, ledger } = executePlan(DEFAULT_RULES, ['領収書_みなとこうぼう_2026-12-01.pdf', 'scan999.pdf']);
    expect(result.movedCount).toBe(1);
    expect(result.skippedCount).toBe(1);
    expect(ledger).toHaveLength(1);
    expect(ledger[0].originalName).toBe('領収書_みなとこうぼう_2026-12-01.pdf');
    expect(ledger[0].newName).toBe('2026-12-01_みなとこうぼう_領収書.pdf');
    expect(ledger[0].destination).toBe('2026-12/領収書/2026-12-01_みなとこうぼう_領収書.pdf');
    expect(existsSync(join(filedDir, '2026-12', '領収書', '2026-12-01_みなとこうぼう_領収書.pdf'))).toBe(true);
    expect(existsSync(join(inboxDir, '領収書_みなとこうぼう_2026-12-01.pdf'))).toBe(false);
    expect(existsSync(join(inboxDir, 'scan999.pdf'))).toBe(true);
  });

  it('never overwrites an existing destination file', () => {
    putInbox('納品書_ひまわり食品_20261205.pdf');
    const first = executePlan(DEFAULT_RULES, ['納品書_ひまわり食品_20261205.pdf']);
    expect(first.result.movedCount).toBe(1);
    putInbox('納品書_ひまわり食品_20261205.pdf');
    const second = executePlan(DEFAULT_RULES, ['納品書_ひまわり食品_20261205.pdf']);
    expect(second.result.movedCount).toBe(0);
    expect(existsSync(join(inboxDir, '納品書_ひまわり食品_20261205.pdf'))).toBe(true);
  });

  it('rejects file names that try to escape the inbox', () => {
    const { result } = executePlan(DEFAULT_RULES, ['../seed.json']);
    expect(result.movedCount).toBe(0);
    expect(result.results[0].reason).toContain('ファイル名が不正です');
  });

  it('does not touch a symlink in the inbox that points outside', () => {
    const outsidePath = join(dir, 'outside-target.pdf');
    writeFileSync(outsidePath, 'secret', 'utf-8');
    symlinkSync(outsidePath, join(inboxDir, '請求書_そとむき_20261203.pdf'), 'file');
    const [planned] = buildPlan(DEFAULT_RULES, ['請求書_そとむき_20261203.pdf']);
    expect(planned.status).toBe('review');
    expect(planned.reason).toContain('シンボリックリンク');
    const { result } = executePlan(DEFAULT_RULES, ['請求書_そとむき_20261203.pdf']);
    expect(result.movedCount).toBe(0);
    expect(readFileSync(outsidePath, 'utf-8')).toBe('secret');
  });

  it('rolls the file back when saving the ledger fails', () => {
    putInbox('領収書_まきもどし_2026-12-02.pdf');
    expect(() => executePlan(DEFAULT_RULES, ['領収書_まきもどし_2026-12-02.pdf'], () => {
      throw new Error('save failed');
    })).toThrow('save failed');
    // 移動したファイルは元の場所へ戻り、仕分け先には残らない。
    expect(existsSync(join(inboxDir, '領収書_まきもどし_2026-12-02.pdf'))).toBe(true);
    expect(existsSync(join(filedDir, '2026-12', '領収書', '2026-12-02_まきもどし_領収書.pdf'))).toBe(false);
  });
});

describe('buildPlan with symlinked destination folder', () => {
  it('marks review when a destination folder is a symlink pointing outside', () => {
    const outsideDir = join(dir, 'filed-outside');
    mkdirSync(outsideDir, { recursive: true });
    const linkParent = join(filedDir, '2027-01');
    mkdirSync(linkParent, { recursive: true });
    symlinkSync(outsideDir, join(linkParent, '請求書'), 'dir');
    const [item] = buildPlan(DEFAULT_RULES, ['請求書_株式会社アオゾラショウテン_20270115.pdf']);
    expect(item.status).toBe('review');
    expect(item.reason).toContain('外を指しています');
  });
});
