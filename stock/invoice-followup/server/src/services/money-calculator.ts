import type { InvoiceLine, MoneyBreakdown, TaxRate } from '@invoice-tailor/shared';

// Amount rule: line amount = floor(quantity * unitPrice).
// Tax per rate group = floor(subtotal * rate / 100). All rounding is floor (切り捨て).
export function calculateMoney(lines: InvoiceLine[]): MoneyBreakdown {
  const rates: TaxRate[] = [10, 8];
  const byRate = rates
    .map((taxRate) => {
      const subtotal = lines
        .filter((l) => l.taxRate === taxRate)
        .reduce((sum, l) => sum + Math.floor(l.quantity * l.unitPrice), 0);
      return { taxRate, subtotal, tax: Math.floor((subtotal * taxRate) / 100) };
    })
    .filter((g) => lines.some((l) => l.taxRate === g.taxRate));
  const subtotal = byRate.reduce((s, g) => s + g.subtotal, 0);
  const taxTotal = byRate.reduce((s, g) => s + g.tax, 0);
  return { byRate, subtotal, taxTotal, total: subtotal + taxTotal };
}

export function paidAmount(invoice: { payments: { amount: number }[] }): number {
  return invoice.payments.reduce((s, p) => s + p.amount, 0);
}
