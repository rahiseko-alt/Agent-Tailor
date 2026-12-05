import type {
  ExtractedTerm,
  Mismatch,
  QuestionDraft,
  StandardTerms,
  TermKey,
} from '@contract-checker/shared';
import { extractTerms } from './extraction/term-extractor.js';
import { detectMissing } from './extraction/gap-detector.js';
import { compareWithStandards } from './extraction/standards-comparator.js';
import { synthesizeQuestions } from './extraction/question-synthesizer.js';

export interface ContractAnalysis {
  terms: ExtractedTerm[];
  missingKeys: TermKey[];
  mismatches: Mismatch[];
  questions: { email: QuestionDraft; short: string };
}

/**
 * パイプライン: analyze（文に切る）→ extract（語句の規則で抜き出す）
 * → gaps（未記載の検出）→ compare（標準条件との照合）
 * → synthesize（確かめる文の下書き）→ format（呼び出し側の形に整える）。
 * 文章が空でも落ちず、全項目が未記載の結果を返す（graceful degradation）。
 */
export function analyzeContract(
  input: { title: string; clientName: string; sourceText: string },
  standards: StandardTerms,
): ContractAnalysis {
  const text = typeof input.sourceText === 'string' ? input.sourceText : '';
  const terms = extractTerms(text);
  const missingKeys = detectMissing(terms);
  const mismatches = compareWithStandards(terms, standards);
  const questions = synthesizeQuestions({
    title: input.title,
    clientName: input.clientName,
    missing: missingKeys,
    mismatches,
    standards,
  });
  return { terms, missingKeys, mismatches, questions };
}
