import { describe, expect, it } from 'vitest';
import { DEFAULT_STANDARD_TERMS } from '@contract-checker/shared';
import { analyzeContract } from './contract-analyzer.js';

describe('analyzeContract', () => {
  it('未記載と違いをまとめて、確かめる文の下書きを作る', () => {
    const result = analyzeContract(
      { title: 'チラシ制作の件', clientName: '株式会社あおぞら商店', sourceText: '制作の件、報酬は20万円でお願いします。納品は来月末まで。支払いは検収後60日以内。' },
      DEFAULT_STANDARD_TERMS,
    );
    expect(result.missingKeys).toContain('rights');
    expect(result.mismatches.map((m) => m.key)).toContain('paymentDue');
    expect(result.questions.email.subject).toContain('チラシ制作の件');
    expect(result.questions.email.body).toContain('株式会社あおぞら商店');
    expect(result.questions.email.body).toContain('権利');
    expect(result.questions.short).toContain('確認です');
  });

  it('不足が無ければ、その旨の下書きになる', () => {
    const result = analyzeContract(
      { title: '保守の件', clientName: '', sourceText: '報酬は100,000円。支払いは検収後30日以内。納期は来月末まで。修正は2回まで。著作権は制作者に帰属する。秘密保持を守る。解約時は進捗分を支払う。' },
      DEFAULT_STANDARD_TERMS,
    );
    expect(result.missingKeys).toEqual([]);
    expect(result.mismatches).toEqual([]);
    expect(result.questions.email.body).toContain('不足や標準との違いはありませんでした');
  });

  it('空の文章でも落ちず、全項目が未記載になる', () => {
    const result = analyzeContract({ title: '空の件', clientName: '', sourceText: '' }, DEFAULT_STANDARD_TERMS);
    expect(result.missingKeys).toHaveLength(7);
    expect(result.questions.email.body).toContain('報酬額');
  });
});
