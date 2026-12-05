import type { Quote } from '@quote-maker/shared';
import { calculateMoney } from './money-calculator.js';
import { analyzeQuote, todayString } from './intelligence/quote-analyzer.js';

export interface MonthlySummary {
  month: string;
  count: number;
  totalAmount: number;
  acceptedCount: number;
  acceptedAmount: number;
  decidedCount: number;
  acceptanceRate: number; // percent, one decimal. 0 when nothing has been decided yet.
}

// Monthly aggregation by issueDate. The acceptance rate counts only quotes
// that received an answer (ACCEPTED or DECLINED), so open quotes never
// dilute it.
export function summarizeMonthly(quotes: Quote[], month: string, today = todayString()): MonthlySummary {
  const target = quotes.filter((q) => q.issueDate.startsWith(month));
  let totalAmount = 0;
  let acceptedCount = 0;
  let acceptedAmount = 0;
  let decidedCount = 0;
  for (const q of target) {
    const total = calculateMoney(q.lines).total;
    totalAmount += total;
    const status = analyzeQuote(q, today).status;
    if (status === 'ACCEPTED') {
      acceptedCount += 1;
      acceptedAmount += total;
      decidedCount += 1;
    } else if (status === 'DECLINED') {
      decidedCount += 1;
    }
  }
  const acceptanceRate = decidedCount > 0 ? Math.round((acceptedCount / decidedCount) * 1000) / 10 : 0;
  return { month, count: target.length, totalAmount, acceptedCount, acceptedAmount, decidedCount, acceptanceRate };
}
