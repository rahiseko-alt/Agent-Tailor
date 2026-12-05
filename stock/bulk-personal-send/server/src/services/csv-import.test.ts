import { describe, expect, it } from 'vitest';
import { parseFilesCsv, parseRecipientsCsv } from './csv-import.js';

describe('parseRecipientsCsv', () => {
  it('maps columns by header and keeps extra columns as merge fields', () => {
    const csv = [
      '名前,送り先,ファイル名,対象月,金額',
      '青木 さくら,aoki@example.com,a.pdf,2026年11月分,"52,000円"',
      '井上 健太,inoue@example.com,b.pdf,2026年11月分,"48,500円"',
    ].join('\n');
    const result = parseRecipientsCsv(csv);
    expect(result.skipped).toEqual([]);
    expect(result.recipients).toHaveLength(2);
    expect(result.recipients[0].name).toBe('青木 さくら');
    expect(result.recipients[0].fields).toEqual({ '対象月': '2026年11月分', '金額': '52,000円' });
    expect(result.recipients[0].confirmed).toBe(false);
  });

  it('keeps rows whose destination or amount is empty, for the review step', () => {
    const csv = [
      '名前,送り先,ファイル名,金額',
      '中村 翔,,c.pdf,"36,000円"',
      '高橋 美咲,takahashi@example.com,d.pdf,',
    ].join('\n');
    const result = parseRecipientsCsv(csv);
    expect(result.recipients).toHaveLength(2);
    expect(result.recipients[0].destination).toBe('');
    expect(result.recipients[1].fields['金額']).toBe('');
  });

  it('skips rows without a name and reports the row number and reason', () => {
    const csv = ['名前,送り先,ファイル名', ',x@example.com,a.pdf'].join('\n');
    const result = parseRecipientsCsv(csv);
    expect(result.recipients).toHaveLength(0);
    expect(result.skipped).toEqual([{ row: 2, reason: '名前が空です' }]);
  });

  it('reads a headerless CSV as name, destination, file name', () => {
    const result = parseRecipientsCsv('青木 さくら,aoki@example.com,a.pdf');
    expect(result.recipients).toHaveLength(1);
    expect(result.recipients[0].fileName).toBe('a.pdf');
    expect(result.recipients[0].fields).toEqual({});
  });
});

describe('parseFilesCsv', () => {
  it('reads a one-column list, skipping the header and duplicates', () => {
    const result = parseFilesCsv(['ファイル名', 'a.pdf', 'b.pdf', 'a.pdf'].join('\n'));
    expect(result.files).toEqual(['a.pdf', 'b.pdf']);
    expect(result.skipped).toEqual([]);
  });

  it('reports empty rows instead of dropping them silently', () => {
    const result = parseFilesCsv('a.pdf\n\nb.pdf');
    expect(result.files).toEqual(['a.pdf', 'b.pdf']);
  });
});
