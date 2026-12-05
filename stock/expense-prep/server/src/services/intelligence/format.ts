import type { JournalEntry } from '@expense-tailor/shared';

function csvCell(value: string | number): string {
  let text = String(value);
  // CSVインジェクション対策: 数式として解釈されうる先頭文字には ' を付ける。
  if (typeof value === 'string' && /^[=+\-@]/.test(text)) text = `'${text}`;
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
