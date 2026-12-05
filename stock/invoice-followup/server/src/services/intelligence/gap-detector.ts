import type { Gap, Invoice } from '@invoice-tailor/shared';

// gaps: detect what is missing for a qualified invoice (適格請求書) and for follow-up.
export function detectGaps(invoice: Invoice): Gap[] {
  const gaps: Gap[] = [];
  if (!invoice.issuerRegistrationNumber) gaps.push({ code: 'NO_REGISTRATION_NUMBER', message: '適格請求書の登録番号が未設定です' });
  if (!invoice.bankAccount) gaps.push({ code: 'NO_BANK_ACCOUNT', message: '振込先が未設定です' });
  if (!invoice.dueDate) gaps.push({ code: 'NO_DUE_DATE', message: '支払期限が未設定です' });
  if (!invoice.lines || invoice.lines.length === 0) gaps.push({ code: 'NO_LINES', message: '明細がありません' });
  if (!invoice.clientContact) gaps.push({ code: 'NO_CLIENT_CONTACT', message: '取引先の連絡先がありません' });
  return gaps;
}
