import type { Expense, Gap } from '@expense-tailor/shared';
import { analyzeExpense } from './analyze.js';
import { computeBudget } from './budget.js';
import { compressExpenses } from './compress.js';
import { formatJournalCsv, formatJournalView } from './format.js';
import { detectAllGaps } from './gaps.js';
import { retrieveExpenses } from './retrieve.js';
import { synthesizeJournal } from './synthesize.js';

export interface PipelineResult {
  budget: ReturnType<typeof computeBudget>;
  csv: string;
  gaps: Gap[];
  journal: ReturnType<typeof synthesizeJournal>;
  journalView: ReturnType<typeof formatJournalView>;
  suggestions: { category: string; expenseId: string; matchedRule: string | null }[];
  summary: ReturnType<typeof compressExpenses>;
}

/**
 * パイプライン: analyze → budget → retrieve → gaps → compress → synthesize → format。
 * 途中失敗時は部分結果を返し、決して何も返さない。
 */
export function runPipeline(expenses: Expense[], month: string): PipelineResult {
  const empty = {
    budget: { byCategory: [], month, total: 0 },
    csv: '日付,摘要,借方科目,借方金額,貸方科目,貸方金額',
    gaps: [] as Gap[],
    journal: [] as ReturnType<typeof synthesizeJournal>,
    journalView: [] as ReturnType<typeof formatJournalView>,
    suggestions: [] as PipelineResult['suggestions'],
    summary: { count: expenses.length, topCategories: [], total: 0 },
  };
  try {
    const suggestions = expenses.map((expense) => {
      const found = analyzeExpense({ description: expense.description, payee: expense.payee });
      return { category: found.category, expenseId: expense.id, matchedRule: found.matchedRule };
    });
    const budget = computeBudget(expenses, month);
    const retrieved = retrieveExpenses(expenses, { month });
    const gaps = detectAllGaps(retrieved);
    const summary = compressExpenses(retrieved);
    const journal = synthesizeJournal(retrieved);
    const hasReceiptById = new Map(retrieved.map((e) => [e.id, e.hasReceipt]));
    const journalView = formatJournalView(journal, hasReceiptById);
    const csv = formatJournalCsv(journal);
    return { budget, csv, gaps, journal, journalView, suggestions, summary };
  } catch {
    return empty;
  }
}
