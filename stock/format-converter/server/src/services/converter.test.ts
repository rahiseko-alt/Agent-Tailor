import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { storeSchema, type Rule } from '@format-converter/shared';
import { convert, ConvertError } from './converter.js';

const seedPath = join(dirname(fileURLToPath(import.meta.url)), '../../seed.json');
const seed = storeSchema.parse(JSON.parse(readFileSync(seedPath, 'utf-8')));
const rule = seed.rules[0];
const sample = (id: string) => seed.samples.find((s) => s.id === id)?.csvText ?? '';

describe('convert with the bundled sample rule', () => {
  it('converts the sakura sample end to end and reports unconvertible rows', () => {
    const result = convert(rule, sample('sample-orders-sakura'));
    expect(result.headers).toEqual(['注文ID', '注文日', '届け先名', '商品コード', '数量', '金額', '備考', '区分']);
    expect(result.totalRows).toBe(4);
    expect(result.convertedRows).toBe(2);
    expect(result.issueRows).toBe(2);
    // Row 2: plain western date, comma amount.
    expect(result.rows[0]).toEqual(['S-1001', '2026-12-01', '山田花子', 'A-100', '2', '12000', '通常配送', '通常']);
    // Row 3: wareki date is converted to YYYY-MM-DD.
    expect(result.rows[1]).toEqual(['S-1002', '2026-12-02', '佐藤一郎', 'B-200', '1', '3500', '', '通常']);
    // Row 4: quantity is empty and required.
    expect(result.issues[0].rowNumber).toBe(4);
    expect(result.issues[0].reasons.join('')).toContain('数量');
    // Row 5: the date is not a date — reported, never guessed.
    expect(result.issues[1].rowNumber).toBe(5);
    expect(result.issues[1].reasons.join('')).toContain('日付として解釈できません');
  });

  it('converts the minato sample: aliases, short wareki, full-width values', () => {
    const result = convert(rule, sample('sample-orders-minato'));
    expect(result.issueRows).toBe(0);
    expect(result.rows[0]).toEqual(['M-2001', '2026-12-01', '田中太郎', 'X-500', '5', '7200', '午前中指定', '通常']);
    expect(result.rows[1]).toEqual(['M-2002', '2026-12-03', '中村直子', 'Y-600', '2', '1980', '', '通常']);
  });

  it('converts the aozora sample even though it has no remarks column', () => {
    const result = convert(rule, sample('sample-orders-aozora'));
    expect(result.issueRows).toBe(0);
    expect(result.rows[0]).toEqual(['A-3001', '2026-12-04', '小林誠', 'Z-700', '4', '10000', '', '通常']);
    expect(result.rows[1][6]).toBe('');
  });

  it('produces output CSV with a BOM and sanitized cells', () => {
    const result = convert(rule, sample('sample-orders-aozora'));
    expect(result.csv.startsWith('\uFEFF')).toBe(true);
    expect(result.csv).toContain('"注文ID","注文日"');
    expect(result.csv).toContain('"A-3001","2026-12-04"');
  });
});

describe('convert rules', () => {
  const simpleRule: Rule = {
    id: 'r1',
    name: 'テスト用',
    description: '',
    columns: [
      { targetName: '名前', sourceColumns: ['氏名'], fixedValue: null, transforms: [], required: true, defaultValue: '' },
      { targetName: '種別', sourceColumns: [], fixedValue: '会員', transforms: [], required: false, defaultValue: '' },
      { targetName: 'メモ', sourceColumns: ['備考'], fixedValue: null, transforms: [], required: false, defaultValue: 'なし' },
    ],
    createdAt: '2026-12-04T00:00:00.000Z',
    updatedAt: '2026-12-04T00:00:00.000Z',
  };

  it('applies fixed values and default values', () => {
    const result = convert(simpleRule, '氏名,備考\n山田,\n');
    expect(result.rows).toEqual([['山田', '会員', 'なし']]);
    expect(result.issueRows).toBe(0);
  });

  it('marks a row whose required value is empty as 要確認 and excludes it', () => {
    const result = convert(simpleRule, '氏名,備考\n,あり\n');
    expect(result.convertedRows).toBe(0);
    expect(result.issues).toEqual([{ rowNumber: 2, reasons: ['必須列「名前」が空です'] }]);
  });

  it('stops the whole conversion when a required source column is missing', () => {
    expect(() => convert(simpleRule, '名前,備考\n山田,x\n')).toThrow(ConvertError);
    expect(() => convert(simpleRule, '名前,備考\n山田,x\n')).toThrow(/必須列の元になる列がありません/);
  });

  it('prefixes formula-like output cells with a single quote', () => {
    const result = convert(simpleRule, '氏名,備考\n=1+1,x\n');
    expect(result.csv).toContain('"\'=1+1"');
  });

  it('skips fully empty lines without counting them', () => {
    const result = convert(simpleRule, '氏名,備考\n山田,x\n\n');
    expect(result.totalRows).toBe(1);
  });
});
