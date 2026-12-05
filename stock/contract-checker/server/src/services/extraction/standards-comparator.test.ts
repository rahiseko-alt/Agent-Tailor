import { describe, expect, it } from 'vitest';
import { DEFAULT_STANDARD_TERMS } from '@contract-checker/shared';
import { extractTerms } from './term-extractor.js';
import { compareWithStandards } from './standards-comparator.js';

const standards = DEFAULT_STANDARD_TERMS; // 支払30日以内、修正2回まで、譲渡しない、進捗分の支払いが必要

function mismatchesFor(text: string) {
  return compareWithStandards(extractTerms(text), standards);
}

describe('compareWithStandards', () => {
  it('標準どおりの条件では印が付かない', () => {
    const result = mismatchesFor('支払いは検収後30日以内。修正は2回まで。著作権は制作者に帰属し、第三者へ譲渡しない。解約する場合は進捗分の報酬を支払う。');
    expect(result).toEqual([]);
  });

  it('支払いが標準より遅いと印が付く', () => {
    const result = mismatchesFor('支払いは検収後60日以内に振り込みます。');
    expect(result).toHaveLength(1);
    expect(result[0].key).toBe('paymentDue');
    expect(result[0].standardValue).toContain('30日以内');
  });

  it('支払期日の日数が読み取れないと要確認の印が付く', () => {
    const result = mismatchesFor('支払いは後日ご相談とします。');
    expect(result).toHaveLength(1);
    expect(result[0].key).toBe('paymentDue');
    expect(result[0].note).toContain('要確認');
  });

  it('修正回数が標準より多い、または無制限だと印が付く', () => {
    expect(mismatchesFor('修正は5回まで対応します。')[0]?.key).toBe('revisionScope');
    expect(mismatchesFor('修正は無制限に対応します。')[0]?.key).toBe('revisionScope');
  });

  it('著作権の譲渡が含まれると印が付く（譲渡しない場合は付かない）', () => {
    const result = mismatchesFor('本業務の著作権は発注者へ譲渡する。');
    expect(result).toHaveLength(1);
    expect(result[0].key).toBe('rights');
    expect(mismatchesFor('著作権は制作者に帰属し、譲渡しない。')).toEqual([]);
  });

  it('進捗分の支払いがない解約条件だと印が付く', () => {
    const result = mismatchesFor('発注者はいつでも無償で解約でき、進捗分の報酬なしとする。');
    expect(result).toHaveLength(1);
    expect(result[0].key).toBe('cancellation');
  });

  it('書かれていない項目には印を付けない（未記載は別の担当）', () => {
    expect(mismatchesFor('報酬は100,000円です。')).toEqual([]);
  });
});
