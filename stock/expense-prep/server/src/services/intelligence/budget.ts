import type { Expense } from '@expense-tailor/shared';

export interface BudgetResult {
  byCategory: { category: string; total: number }[];
  month: string;
  total: number;
}

/** budget: 月の科目別合計を出す。端数は切り捨て。失敗しても空の集計を返す。 */
export function computeBudget(expenses: Expense[], month: string): BudgetResult {
  try {
    const totals = new Map<string, number>();
    let total = 0;
    for (const expense of expenses) {
      if (!expense.date || !expense.date.startsWith(month)) continue;
      const amount = Math.floor(expense.amount ?? 0);
      total += amount;
      totals.set(expense.category, (totals.get(expense.category) ?? 0) + amount);
    }
    return {
      byCategory: [...totals.entries()]
        .map(([category, value]) => ({ category, total: Math.floor(value) }))
        .sort((a, b) => b.total - a.total),
      month,
      total: Math.floor(total),
    };
  } catch {
    return { byCategory: [], month, total: 0 };
  }
}
