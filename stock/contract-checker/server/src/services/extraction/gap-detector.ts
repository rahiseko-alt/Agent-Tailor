import {
  TERM_LABELS,
  type ExtractedTerm,
  type TermKey,
} from '@contract-checker/shared';

/**
 * 書かれていない条件（未記載）を検出する。
 * 未記載は「要確認」として出し、相手へ確かめる文の下書きに回す。
 */
export function detectMissing(terms: ExtractedTerm[]): TermKey[] {
  // 書かれていない項目に加え、書かれていても確定していない項目（uncertain）も「要確認」に回す
  return terms.filter((t) => !t.found || t.uncertain).map((t) => t.key);
}

export function missingMessages(missing: TermKey[]): string[] {
  return missing.map((key) => `${TERM_LABELS[key]}が書かれていません（要確認）`);
}
