import type { BusinessProfile, Quote } from '@quote-maker/shared';
import { calculateMoney } from '../money-calculator.js';
import { csvCell } from '../../lib/csv.js';

// format: turn an ACCEPTED quote into a CSV that can be keyed into an invoice
// (or imported by the invoice-followup product / accounting software).
// Line amounts and taxes follow the same floor rules as money-calculator.
export function formatInvoiceCsv(quote: Quote, profile: BusinessProfile | null): string {
  const money = calculateMoney(quote.lines);
  const rows: string[][] = [
    ['取引先', quote.clientName],
    ['見積タイトル', quote.title],
    ['発行日', quote.issueDate],
    ['有効期限', quote.validUntil ?? ''],
    ['発行者', profile?.businessName ?? ''],
    ['登録番号', profile?.registrationNumber ?? ''],
    ['振込先', profile?.bankAccount ?? ''],
    [],
    ['品目', '数量', '単価', '税率', '金額'],
    ...quote.lines.map((l) => [
      l.description, String(l.quantity), String(l.unitPrice), `${l.taxRate}%`,
      String(Math.floor(l.quantity * l.unitPrice)),
    ]),
    [],
    ['税率', '小計', '消費税'],
    ...money.byRate.map((g) => [`${g.taxRate}%`, String(g.subtotal), String(g.tax)]),
    ['合計（税抜）', String(money.subtotal)],
    ['消費税計', String(money.taxTotal)],
    ['合計（税込）', String(money.total)],
  ];
  return `\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\n')}\n`;
}
