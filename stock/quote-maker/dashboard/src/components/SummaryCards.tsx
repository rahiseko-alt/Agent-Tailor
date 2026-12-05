import type { FC } from 'react';
import type { MonthlySummary } from '../lib/api.js';
import { yen } from '../lib/api.js';

export interface SummaryCardsProps {
  summary: MonthlySummary | null;
}

export const SummaryCards: FC<SummaryCardsProps> = ({ summary }) => {
  if (!summary) return null;
  const cards: [string, string][] = [
    ['今月の見積件数', `${summary.count}件`],
    ['今月の見積金額', yen(summary.totalAmount)],
    ['承諾された件数', `${summary.acceptedCount}件`],
    ['承諾率（回答済みの中で）', `${summary.acceptanceRate}%`],
  ];
  return (
    <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {cards.map(([label, value]) => (
        <div key={label} className="rounded-lg border bg-white p-4 shadow-sm">
          <p className="text-sm text-gray-500">{label}</p>
          <p className="text-xl font-bold">{value}</p>
        </div>
      ))}
    </section>
  );
};
