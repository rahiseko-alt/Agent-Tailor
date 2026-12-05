import { PaymentMethodLabels } from '@expense-tailor/shared';
import type { Expense, JournalEntry } from '@expense-tailor/shared';

/** synthesize: 仕訳の下書きを生成する。借方=提案科目、貸方=支払方法で決まる。 */
export function synthesizeJournal(expenses: Expense[]): JournalEntry[] {
  try {
    // 金額・日付が未入力（要確認）のものは仕訳にしない。
    return expenses.flatMap((expense) => {
      if (expense.amount === null || expense.date === null) return [];
      const amount = Math.floor(expense.amount);
      return [{
        creditAccount: PaymentMethodLabels[expense.paymentMethod],
        creditAmount: amount,
        date: expense.date,
        debitAccount: expense.category,
        debitAmount: amount,
        description: expense.description,
        expenseId: expense.id,
        payee: expense.payee,
      }];
    });
  } catch {
    return [];
  }
}
