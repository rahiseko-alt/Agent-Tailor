import type { Expense, MonthlySummary } from '@expense-tailor/shared';

/** 月次集計: 科目別・支払方法別の合計。端数は切り捨てで統一。 */
export function computeMonthlySummary(expenses: Expense[], month: string): MonthlySummary {
  const inMonth = expenses.filter((expense) => expense.date !== null && expense.date.startsWith(month));
  const byCategory = new Map<string, number>();
  const byPaymentMethod = new Map<string, number>();
  let total = 0;
  let noReceiptCount = 0;
  let unclassifiedCount = 0;
  for (const expense of inMonth) {
    const amount = Math.floor(expense.amount ?? 0);
    total += amount;
    byCategory.set(expense.category, (byCategory.get(expense.category) ?? 0) + amount);
    byPaymentMethod.set(expense.paymentMethod, (byPaymentMethod.get(expense.paymentMethod) ?? 0) + amount);
    if (!expense.hasReceipt) noReceiptCount += 1;
    if (expense.category === '未分類') unclassifiedCount += 1;
  }
  const byCategoryList = [...byCategory.entries()]
    .map(([category, value]) => ({ category: category as MonthlySummary['byCategory'][number]['category'], total: Math.floor(value) }))
    .sort((a, b) => b.total - a.total);
  const byPaymentMethodList = [...byPaymentMethod.entries()]
    .map(([paymentMethod, value]) => ({
      paymentMethod: paymentMethod as MonthlySummary['byPaymentMethod'][number]['paymentMethod'],
      total: Math.floor(value),
    }))
    .sort((a, b) => b.total - a.total);
  return {
    byCategory: byCategoryList,
    byPaymentMethod: byPaymentMethodList,
    count: inMonth.length,
    month,
    noReceiptCount,
    topCategories: byCategoryList.slice(0, 3),
    total: Math.floor(total),
    unclassifiedCount,
  };
}

export function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}
