export interface SummaryCardsProps {
  analysis: {
    confirmedCount: number;
    openSlotCount: number;
    tentativeCount: number;
    tomorrowTentativeCount: number;
  } | null;
}

export function SummaryCards({ analysis }: SummaryCardsProps) {
  if (!analysis) return null;
  const cards = [
    { label: '空き枠', value: `${analysis.openSlotCount}件` },
    { label: '仮押さえ', value: `${analysis.tentativeCount}件` },
    { label: '確定', value: `${analysis.confirmedCount}件` },
    { label: '明日の仮押さえ（要確認）', value: `${analysis.tomorrowTentativeCount}件` },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {cards.map((c) => (
        <div key={c.label} className="rounded border bg-white p-3">
          <div className="text-xs text-gray-500">{c.label}</div>
          <div className="text-xl font-bold">{c.value}</div>
        </div>
      ))}
    </div>
  );
}
