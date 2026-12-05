import type { Expense } from '@expense-tailor/shared';

export interface CompressedSummary {
  count: number;
  topCategories: { category: string; total: number }[];
  total: number;
}

/** compress: 一覧を科目別トップ3へ圧縮する。失敗しても空の要約を返す。 */
export function compressExpenses(expenses: Expense[]): CompressedSummary {
  try {
    const totals = new Map<string, number>();
    let total = 0;
    for (const expense of expenses) {
      const amount = Math.floor(expense.amount ?? 0);
      total += amount;
      totals.set(expense.category, (totals.get(expense.category) ?? 0) + amount);
    }
    const topCategories = [...totals.entries()]
      .map(([category, value]) => ({ category, total: Math.floor(value) }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 3);
    return { count: expenses.length, topCategories, total: Math.floor(total) };
  } catch {
    return { count: expenses.length, topCategories: [], total: 0 };
  }
}
