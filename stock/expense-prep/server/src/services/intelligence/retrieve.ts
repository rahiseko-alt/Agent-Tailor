import type { Expense } from '@expense-tailor/shared';

export interface RetrieveOptions {
  category?: string;
  month?: string;
  query?: string;
}

/** retrieve: 条件で経費を取り出す。失敗しても空配列を返す。 */
export function retrieveExpenses(expenses: Expense[], options: RetrieveOptions = {}): Expense[] {
  try {
    return expenses.filter((expense) => {
      if (options.month && !(expense.date ?? '').startsWith(options.month)) return false;
      if (options.category && expense.category !== options.category) return false;
      if (options.query) {
        const text = `${expense.description} ${expense.payee}`;
        if (!text.includes(options.query)) return false;
      }
      return true;
    });
  } catch {
    return [];
  }
}
