import type { JournalEntry } from '@expense-tailor/shared';

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** format (CSV): 会計ソフト取込用の形式。日付、摘要、借方科目、借方金額、貸方科目、貸方金額。 */
export function formatJournalCsv(entries: JournalEntry[]): string {
  const header = '日付,摘要,借方科目,借方金額,貸方科目,貸方金額';
  const rows = entries.map((entry) =>
    [entry.date, entry.description, entry.debitAccount, entry.debitAmount, entry.creditAccount, entry.creditAmount]
      .map(csvCell)
      .join(','),
  );
  return [header, ...rows].join('\n');
}

/** format (画面表示): 仕訳帳の画面表示用の別形式。支払先と領収書の有無も含む。 */
export function formatJournalView(entries: JournalEntry[], hasReceiptById: Map<string, boolean>) {
  return entries.map((entry) => ({
    creditAccount: entry.creditAccount,
    creditAmount: entry.creditAmount,
    date: entry.date,
    debitAccount: entry.debitAccount,
    debitAmount: entry.debitAmount,
    description: entry.description,
    expenseId: entry.expenseId,
    hasReceipt: hasReceiptById.get(entry.expenseId) ?? false,
    payee: entry.payee,
  }));
}
