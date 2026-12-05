import type { Quote, QuoteStatus } from '@quote-maker/shared';
import { calculateMoney } from '../money-calculator.js';

export interface Analysis {
  status: QuoteStatus;
  daysLeft: number | null;
  total: number;
}

function dayDiff(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

export function todayString(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

// analyze: first step of the pipeline. Never throws; falls back to the stored status.
// EXPIRED is derived here: a DRAFT or SENT quote whose validUntil has passed.
// ACCEPTED and DECLINED are final answers and never become EXPIRED.
export function analyzeQuote(quote: Quote, today = todayString()): Analysis {
  try {
    const total = calculateMoney(quote.lines).total;
    const daysLeft = quote.validUntil ? dayDiff(today, quote.validUntil) : null;
    let status: QuoteStatus = quote.status;
    if ((quote.status === 'DRAFT' || quote.status === 'SENT') && daysLeft !== null && daysLeft < 0) {
      status = 'EXPIRED';
    }
    return { status, daysLeft, total };
  } catch {
    return { status: quote.status, daysLeft: null, total: 0 };
  }
}
