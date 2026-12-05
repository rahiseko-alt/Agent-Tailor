import { describe, expect, it } from 'vitest';
import { normalizeName } from './normalize.js';

describe('normalizeName', () => {
  it('converts halfwidth katakana to fullwidth', () => {
    expect(normalizeName('ｱｵｿﾞﾗｼｮｳﾃﾝ')).toBe('アオゾラショウテン');
  });

  it('removes kanji legal forms at the head', () => {
    expect(normalizeName('株式会社アオゾラショウテン')).toBe('アオゾラショウテン');
    expect(normalizeName('有限会社タンポポウンソウ')).toBe('タンポポウンソウ');
    expect(normalizeName('合同会社ミナトコウボウ')).toBe('ミナトコウボウ');
  });

  it('removes katakana and parenthesized legal forms', () => {
    expect(normalizeName('カブシキガイシャタナカ')).toBe('タナカ');
    expect(normalizeName('（株）タナカ')).toBe('タナカ');
    expect(normalizeName('タナカ（同）')).toBe('タナカ');
    expect(normalizeName('カ）タナカ')).toBe('タナカ');
  });

  it('converts hiragana to katakana', () => {
    expect(normalizeName('さくらじゅく')).toBe('サクラジュク');
    expect(normalizeName('かもめいんさつ')).toBe('カモメインサツ');
  });

  it('removes spaces', () => {
    expect(normalizeName('ミナト コウボウ')).toBe('ミナトコウボウ');
    expect(normalizeName('ミナト　コウボウ')).toBe('ミナトコウボウ');
  });

  it('absorbs long-vowel differences', () => {
    expect(normalizeName('サーバー保守')).toBe(normalizeName('サーバ保守'));
  });

  it('removes symbols such as the middle dot', () => {
    expect(normalizeName('ミナト・コウボウ')).toBe('ミナトコウボウ');
  });

  it('makes differently written versions of the same name equal', () => {
    expect(normalizeName('株式会社アオゾラショウテン')).toBe(normalizeName('ｱｵｿﾞﾗｼｮｳﾃﾝ'));
    expect(normalizeName('さくらじゅく')).toBe(normalizeName('サクラジュク'));
  });

  it('does not guess kanji readings (that is what the mapping table is for)', () => {
    expect(normalizeName('山田電気設備')).not.toBe(normalizeName('ヤマダデンキセツビ'));
  });
});
