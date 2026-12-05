import type { Expense, Gap } from '@expense-tailor/shared';

export const GAP_MESSAGES: Record<string, string> = {
  AMOUNT_INVALID: '金額が0以下です',
  FUTURE_DATE: '未来の日付です',
  NO_PAYEE: '支払先がありません',
  NO_RECEIPT: '領収書がありません',
  OCR_AMOUNT_MISSING: 'OCRで金額が取れませんでした',
  OCR_DATE_MISSING: 'OCRで日付が取れませんでした',
  UNCLASSIFIED: '勘定科目が未分類のままです',
};

function todayString(today: Date): string {
  return today.toISOString().slice(0, 10);
}

/** gaps: 1件の不足を検出する（基本5種＋OCR由来2種）。 */
export function detectGaps(expense: Expense, today = new Date()): Gap[] {
  const gaps: Gap[] = [];
  try {
    if (!expense.hasReceipt) {
      gaps.push({ expenseId: expense.id, message: GAP_MESSAGES.NO_RECEIPT, type: 'NO_RECEIPT' });
    }
    if (!expense.payee || expense.payee.trim() === '') {
      gaps.push({ expenseId: expense.id, message: GAP_MESSAGES.NO_PAYEE, type: 'NO_PAYEE' });
    }
    if (expense.amount === null || expense.amount <= 0) {
      gaps.push({ expenseId: expense.id, message: GAP_MESSAGES.AMOUNT_INVALID, type: 'AMOUNT_INVALID' });
    }
    if (expense.date && expense.date > todayString(today)) {
      gaps.push({ expenseId: expense.id, message: GAP_MESSAGES.FUTURE_DATE, type: 'FUTURE_DATE' });
    }
    if (expense.category === '未分類') {
      gaps.push({ expenseId: expense.id, message: GAP_MESSAGES.UNCLASSIFIED, type: 'UNCLASSIFIED' });
    }
    if (expense.ocrMissingFields?.includes('amount')) {
      gaps.push({ expenseId: expense.id, message: GAP_MESSAGES.OCR_AMOUNT_MISSING, type: 'OCR_AMOUNT_MISSING' });
    }
    if (expense.ocrMissingFields?.includes('date')) {
      gaps.push({ expenseId: expense.id, message: GAP_MESSAGES.OCR_DATE_MISSING, type: 'OCR_DATE_MISSING' });
    }
  } catch {
    // 部分結果を返す。何も返さないことはしない。
  }
  return gaps;
}

export function detectAllGaps(expenses: Expense[], today = new Date()): Gap[] {
  return expenses.flatMap((expense) => detectGaps(expense, today));
}
