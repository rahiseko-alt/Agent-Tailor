import { describe, expect, it } from 'vitest';
import { analyzeExpense, suggestAccount } from './analyze.js';

describe('suggestAccount', () => {
  it('新幹線の出張は旅費交通費になる', () => {
    expect(suggestAccount('新幹線で出張', 'JR東海')).toEqual({
      category: '旅費交通費',
      matchedRule: '旅費交通費: 交通・出張・宿泊の語句',
    });
  });
  it('携帯電話は通信費になる', () => {
    expect(suggestAccount('携帯電話の料金', '携帯会社').category).toBe('通信費');
  });
  it('家賃は地代家賃になる', () => {
    expect(suggestAccount('事務所の家賃', '').category).toBe('地代家賃');
  });
  it('電気代は水道光熱費になる', () => {
    expect(suggestAccount('電気代', '電力会社').category).toBe('水道光熱費');
  });
  it('文具は消耗品費になる', () => {
    expect(suggestAccount('文具を買った', '文房具店').category).toBe('消耗品費');
  });
  it('広告は広告宣伝費になる', () => {
    expect(suggestAccount('Google広告の費用', '').category).toBe('広告宣伝費');
  });
  it('外注は外注工賃になる', () => {
    expect(suggestAccount('デザイン料', 'デザイナー').category).toBe('外注工賃');
  });
  it('該当なしは未分類になり、規則はnullになる', () => {
    expect(suggestAccount('XYZサービス利用料', 'XYZサービス')).toEqual({
      category: '未分類',
      matchedRule: null,
    });
  });
  it('analyzeExpenseは同じ提案を返す', () => {
    expect(analyzeExpense({ description: 'カフェで打ち合わせ', payee: '' }).category).toBe('会議費');
  });
});
