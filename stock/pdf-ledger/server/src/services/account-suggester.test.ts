import { describe, expect, it } from 'vitest';
import type { AccountRule } from '@pdf-ledger/shared';
import { suggestAccount } from './account-suggester.js';

const rules: AccountRule[] = [
  { keyword: '手数料', account: '支払手数料', side: 'both' },
  { keyword: '家賃', account: '地代家賃', side: 'withdrawal' },
  { keyword: '売上', account: '売上高', side: 'deposit' },
  { keyword: '売上', account: '雑収入', side: 'withdrawal' },
];

describe('suggestAccount', () => {
  it('proposes the account and reports the keyword that matched', () => {
    const result = suggestAccount('家賃 11月分', 'withdrawal', rules);
    expect(result).toEqual({ account: '地代家賃', matchedKeyword: '家賃' });
  });

  it('respects the side of a rule', () => {
    expect(suggestAccount('売上入金', 'deposit', rules).account).toBe('売上高');
    expect(suggestAccount('売上入金', 'withdrawal', rules).account).toBe('雑収入');
    expect(suggestAccount('家賃', 'deposit', rules).account).toBeNull();
  });

  it('applies both-side rules to either side', () => {
    expect(suggestAccount('振込手数料', 'withdrawal', rules).account).toBe('支払手数料');
    expect(suggestAccount('手数料収入', 'deposit', rules).account).toBe('支払手数料');
  });

  it('returns no proposal when nothing matches', () => {
    expect(suggestAccount('ナゾノフリコミ', 'deposit', rules)).toEqual({ account: null, matchedKeyword: null });
  });
});
