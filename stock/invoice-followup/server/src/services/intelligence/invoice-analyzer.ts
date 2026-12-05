import type { Invoice, InvoiceStatus } from '@invoice-tailor/shared';
import { calculateMoney, paidAmount } from '../money-calculator.js';

export interface Analysis {
  status: InvoiceStatus;
  overdueDays: number;
  daysUntilDue: number | null;
  total: number;
  paid: number;
  unpaid: number;
}

function dayDiff(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

export function todayString(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

// analyze: first step of the pipeline. Never throws; falls back to UNSENT.
export function analyzeInvoice(invoice: Invoice, today = todayString()): Analysis {
  try {
    const total = calculateMoney(invoice.lines).total;
    const paid = paidAmount(invoice);
    const unpaid = Math.max(0, total - paid);
    const daysUntilDue = invoice.dueDate ? dayDiff(today, invoice.dueDate) : null;
    const overdueDays = daysUntilDue !== null && daysUntilDue < 0 && unpaid > 0 ? -daysUntilDue : 0;
    let status: InvoiceStatus;
    if (total > 0 && paid >= total) status = 'PAID';
    else if (paid > 0) status = 'PARTIAL';
    else if (!invoice.sentAt) status = 'UNSENT';
    else if (daysUntilDue === null || daysUntilDue > 0) status = 'SENT';
    else if (daysUntilDue === 0) status = 'DUE_TODAY';
    else status = 'OVERDUE';
    return { status, overdueDays, daysUntilDue, total, paid, unpaid };
  } catch {
    return { status: 'UNSENT', overdueDays: 0, daysUntilDue: null, total: 0, paid: 0, unpaid: 0 };
  }
}
