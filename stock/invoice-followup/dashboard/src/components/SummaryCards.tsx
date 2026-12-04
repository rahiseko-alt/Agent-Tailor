import type { FC } from 'react';
import type { MonthlySummary } from '../lib/api.js';
import { yen } from '../lib/api.js';

export interface SummaryCardsProps { summary: MonthlySummary | null; }

export const SummaryCards: FC<SummaryCardsProps> = ({ summary }) => {
  if (!summary) return <p className="text-gray-500">集計を読み込んでいます。</p>;
  const cards = [
    ['今月の発行総額', summary.issuedTotal], ['入金済み', summary.paidTotal],
    ['未収', summary.unpaidTotal], ['消費税計', summary.taxTotal],
  ] as const;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {cards.map(([label, value]) => (
        <div key={label} className="rounded-lg border bg-white p-4 shadow-sm">
          <p className="text-sm text-gray-500">{label}</p>
          <p className="text-xl font-bold">{yen(value)}</p>
        </div>
      ))}
    </div>
  );
};
