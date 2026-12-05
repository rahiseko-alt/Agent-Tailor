import { describe, expect, it } from 'vitest';
import { extractReceipt } from './receipt-extractor.js';

const SAMPLE_BLOB = 'サンプル商店領収書2026年12月3日コピー用紙1,100円ボールペン550円合計1,650円消費税 150円ありがとうございました';

describe('extractReceipt', () => {
  it('改行なしの塊テキストから日付・金額・支払先を取る', () => {
    const result = extractReceipt(SAMPLE_BLOB);
    expect(result.date).toBe('2026-12-03');
    expect(result.amount).toBe(1650);
    expect(result.payee).toBe('サンプル商店');
    expect(result.missingFields).toEqual([]);
    expect(result.description).toContain('コピー用紙');
  });
  it('合計の金額を消費税より優先する', () => {
    const result = extractReceipt('店\n合計 550円\n消費税 5,000円');
    expect(result.amount).toBe(550);
  });
  it('スラッシュ区切りの日付を取る', () => {
    expect(extractReceipt('テスト店\n2026/12/03\n合計 800円').date).toBe('2026-12-03');
  });
  it('ハイフン区切りの日付を取る', () => {
    expect(extractReceipt('テスト店\n2026-12-03\n合計 800円').date).toBe('2026-12-03');
  });
  it('改行ありテキストの先頭行を支払先にする', () => {
    const result = extractReceipt('サンプル商店\n領収書\n2026年12月3日\n合計 1,650円');
    expect(result.payee).toBe('サンプル商店');
  });
  it('金額が無い場合は null で missingFields に amount が入る', () => {
    const result = extractReceipt('サンプル商店\n領収書\n2026年12月3日');
    expect(result.amount).toBeNull();
    expect(result.missingFields).toContain('amount');
  });
  it('日付が無い場合は null で missingFields に date が入る', () => {
    const result = extractReceipt('サンプル商店\n合計 1,650円');
    expect(result.date).toBeNull();
    expect(result.missingFields).toContain('date');
  });
  it('全角数字を半角として読む', () => {
    const result = extractReceipt('サンプル商店\n２０２６年１２月３日\n合計 １,６５０円');
    expect(result.date).toBe('2026-12-03');
    expect(result.amount).toBe(1650);
  });
});
