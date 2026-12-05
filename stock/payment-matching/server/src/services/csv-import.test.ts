import { describe, expect, it } from 'vitest';
import { CsvRowLimitError, parseAmount, parseBankCsv, parseCsv, parseDate, parseReceivablesCsv } from './csv-import.js';
import { MAX_CSV_ROWS } from '../config.js';

describe('parseCsv', () => {
  it('handles quoted fields with commas and CRLF', () => {
    const rows = parseCsv('a,"1,000",x\r\nb,"2,500",y\r\n');
    expect(rows).toEqual([['a', '1,000', 'x'], ['b', '2,500', 'y']]);
  });
});

describe('parseAmount / parseDate', () => {
  it('parses amounts with commas, yen marks and fullwidth digits', () => {
    expect(parseAmount('88,000')).toBe(88000);
    expect(parseAmount('88,000円')).toBe(88000);
    expect(parseAmount('８８０００')).toBe(88000);
    expect(parseAmount('abc')).toBeNull();
  });

  it('parses common Japanese date formats', () => {
    expect(parseDate('2026/12/3')).toBe('2026-12-03');
    expect(parseDate('2026-12-03')).toBe('2026-12-03');
    expect(parseDate('2026年12月3日')).toBe('2026-12-03');
    expect(parseDate('20261203')).toBe('2026-12-03');
    expect(parseDate('2026/13/1')).toBeNull();
    expect(parseDate('未定')).toBeNull();
  });
});

describe('parseBankCsv', () => {
  it('reads a bank CSV with headers', () => {
    const { entries, skipped } = parseBankCsv(
      '日付,名前,金額\n2026/12/02,ｱｵｿﾞﾗｼｮｳﾃﾝ,"88,000"\n2026/12/03,タナカ商店,"10,000"\n',
    );
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ date: '2026-12-02', name: 'ｱｵｿﾞﾗｼｮｳﾃﾝ', amount: 88000 });
    expect(skipped).toHaveLength(0);
  });

  it('reads a headerless bank CSV positionally', () => {
    const { entries } = parseBankCsv('2026/12/02,タナカ商店,"10,000"\n');
    expect(entries).toHaveLength(1);
    expect(entries[0].amount).toBe(10000);
  });

  it('reports unreadable rows instead of dropping them silently', () => {
    const { entries, skipped } = parseBankCsv(
      '日付,名前,金額\n不明,タナカ商店,"10,000"\n2026/12/02,タナカ商店,0\n2026/12/02,,"5,000"\n',
    );
    expect(entries).toHaveLength(0);
    expect(skipped).toHaveLength(3);
    expect(skipped.map((s) => s.row)).toEqual([2, 3, 4]);
  });
});

describe('parseReceivablesCsv', () => {
  it('reads a receivables CSV with headers', () => {
    const { receivables, skipped } = parseReceivablesCsv(
      '取引先名,請求金額,期限,請求番号\n株式会社あおぞら商店,"88,000",2026/12/14,SEIKYU-001\n',
    );
    expect(receivables).toHaveLength(1);
    expect(receivables[0]).toMatchObject({
      clientName: '株式会社あおぞら商店', amount: 88000, dueDate: '2026-12-14', invoiceNumber: 'SEIKYU-001',
    });
    expect(skipped).toHaveLength(0);
  });

  it('reports rows whose due date cannot be read', () => {
    const { receivables, skipped } = parseReceivablesCsv(
      '取引先名,請求金額,期限\nタナカ商店,"10,000",未定\n',
    );
    expect(receivables).toHaveLength(0);
    expect(skipped).toHaveLength(1);
  });
});

describe('CSV row limit', () => {
  it('rejects a bank CSV with more data rows than the limit', () => {
    const lines = ['日付,名前,金額'];
    for (let i = 0; i < MAX_CSV_ROWS + 1; i += 1) lines.push('2026-12-01,タナカ商店,1000');
    expect(() => parseBankCsv(lines.join('\n'))).toThrow(CsvRowLimitError);
  });

  it('rejects a receivables CSV with more data rows than the limit', () => {
    const lines = ['取引先名,請求金額,期限'];
    for (let i = 0; i < MAX_CSV_ROWS + 1; i += 1) lines.push('タナカ商店,1000,2026-12-10');
    expect(() => parseReceivablesCsv(lines.join('\n'))).toThrow(CsvRowLimitError);
  });

  it('accepts a CSV exactly at the limit', () => {
    const lines = ['日付,名前,金額'];
    for (let i = 0; i < MAX_CSV_ROWS; i += 1) lines.push('2026-12-01,タナカ商店,1000');
    expect(parseBankCsv(lines.join('\n')).entries).toHaveLength(MAX_CSV_ROWS);
  });
});
