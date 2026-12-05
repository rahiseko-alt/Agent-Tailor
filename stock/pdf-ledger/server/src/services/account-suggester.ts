import type { AccountRule } from '@pdf-ledger/shared';

export interface AccountSuggestion {
  account: string | null;
  matchedKeyword: string | null;
}

// Proposes the counter account for one statement line. Rules are tried in
// order and the first keyword found in the description wins; the keyword
// that matched is returned as well so the screen can show why this account
// was proposed. No match means no proposal (the line stays 要確認) rather
// than a guessed account.
export function suggestAccount(
  description: string,
  side: 'withdrawal' | 'deposit',
  rules: AccountRule[],
): AccountSuggestion {
  for (const rule of rules) {
    if (rule.side !== 'both' && rule.side !== side) continue;
    if (description.includes(rule.keyword)) {
      return { account: rule.account, matchedKeyword: rule.keyword };
    }
  }
  return { account: null, matchedKeyword: null };
}
