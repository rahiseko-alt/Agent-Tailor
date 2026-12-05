import { describe, expect, it } from 'vitest';
import {
  applyTransform, formatDate, normalizeAmount, parseDate, toHankaku, toZenkaku, TransformError,
} from './transforms.js';

describe('parseDate', () => {
  it('parses western dates with different separators', () => {
    expect(parseDate('2026/12/1')).toEqual({ y: 2026, m: 12, d: 1 });
    expect(parseDate('2026-12-01')).toEqual({ y: 2026, m: 12, d: 1 });
    expect(parseDate('2026.12.1')).toEqual({ y: 2026, m: 12, d: 1 });
    expect(parseDate('2026年12月1日')).toEqual({ y: 2026, m: 12, d: 1 });
    expect(parseDate('20261201')).toEqual({ y: 2026, m: 12, d: 1 });
  });

  it('parses wareki (Japanese era) dates', () => {
    expect(parseDate('令和8年12月2日')).toEqual({ y: 2026, m: 12, d: 2 });
    expect(parseDate('令和元年5月1日')).toEqual({ y: 2019, m: 5, d: 1 });
    expect(parseDate('平成31年4月30日')).toEqual({ y: 2019, m: 4, d: 30 });
    expect(parseDate('昭和64年1月7日')).toEqual({ y: 1989, m: 1, d: 7 });
    expect(parseDate('R8.12.3')).toEqual({ y: 2026, m: 12, d: 3 });
    expect(parseDate('H30/1/5')).toEqual({ y: 2018, m: 1, d: 5 });
  });

  it('parses full-width digits', () => {
    expect(parseDate('２０２６/１２/１')).toEqual({ y: 2026, m: 12, d: 1 });
  });

  it('returns null for non-dates and impossible dates instead of guessing', () => {
    expect(parseDate('未定')).toBeNull();
    expect(parseDate('2026/13/1')).toBeNull();
    expect(parseDate('2026/2/30')).toBeNull();
    expect(parseDate('来週')).toBeNull();
    expect(parseDate('')).toBeNull();
  });
});

describe('formatDate', () => {
  const ymd = { y: 2026, m: 12, d: 2 };
  it('formats into each output format', () => {
    expect(formatDate(ymd, 'YYYY-MM-DD')).toBe('2026-12-02');
    expect(formatDate(ymd, 'YYYY/MM/DD')).toBe('2026/12/02');
    expect(formatDate(ymd, 'YYYYMMDD')).toBe('20261202');
    expect(formatDate(ymd, 'YYYY年M月D日')).toBe('2026年12月2日');
  });
});

describe('normalizeAmount', () => {
  it('strips commas, currency marks and spaces', () => {
    expect(normalizeAmount('12,000')).toBe('12000');
    expect(normalizeAmount('￥7,200')).toBe('7200');
    expect(normalizeAmount('3,500円')).toBe('3500');
    expect(normalizeAmount(' 1980 ')).toBe('1980');
  });

  it('unifies full-width digits', () => {
    expect(normalizeAmount('５')).toBe('5');
    expect(normalizeAmount('１２，０００')).toBe('12000');
  });

  it('throws for values that are not amounts', () => {
    expect(() => normalizeAmount('未定')).toThrow(TransformError);
    expect(() => normalizeAmount('12,00a')).toThrow(TransformError);
    expect(() => normalizeAmount('')).toThrow(TransformError);
  });
});

describe('width transforms', () => {
  it('converts full-width alphanumeric to half-width', () => {
    expect(toHankaku('Ｘ-５００')).toBe('X-500');
    expect(toHankaku('ＡＢＣ　１２３')).toBe('ABC 123');
  });
  it('converts half-width alphanumeric to full-width', () => {
    expect(toZenkaku('A-100')).toBe('Ａ-１００');
  });
});

describe('applyTransform', () => {
  it('applies the date transform with the chosen output format', () => {
    expect(applyTransform('令和8年12月2日', { type: 'date', dateFormat: 'YYYY/MM/DD' })).toBe('2026/12/02');
    expect(applyTransform('2026/12/1', { type: 'date' })).toBe('2026-12-01');
  });
  it('throws a TransformError for an unparseable date', () => {
    expect(() => applyTransform('未定', { type: 'date' })).toThrow(TransformError);
  });
  it('trims whitespace including full-width spaces at the edges', () => {
    expect(applyTransform('　 山田花子 ', { type: 'trim' })).toBe('山田花子');
  });
});
