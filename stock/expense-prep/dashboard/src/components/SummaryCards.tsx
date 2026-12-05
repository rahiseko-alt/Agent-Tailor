import type { MonthlySummaryDto } from '../lib/api.js';

export interface SummaryCardsProps {
  error: string | null;
  loading: boolean;
  summary: MonthlySummaryDto | null;
}

export function SummaryCards({ error, loading, summary }: SummaryCardsProps) {
  if (loading) return <div className="rounded border bg-white p-4">集計を読み込んでいます。</div>;
  if (error) return <div className="rounded border bg-white p-4 text-red-700">集計の読み込みに失敗しました。{error}</div>;
  if (!summary) return <div className="rounded border bg-white p-4">集計がありません。</div>;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <div className="rounded border bg-white p-4"><p className="text-sm text-gray-500">経費総額（切り捨て）</p><p className="text-2xl font-bold">{summary.total.toLocaleString()}円</p></div>
      <div className="rounded border bg-white p-4"><p className="text-sm text-gray-500">件数</p><p className="text-2xl font-bold">{summary.count}件</p></div>
      <div className="rounded border bg-white p-4"><p className="text-sm text-gray-500">領収書なし</p><p className="text-2xl font-bold">{summary.noReceiptCount}件</p></div>
      <div className="rounded border bg-white p-4"><p className="text-sm text-gray-500">未分類</p><p className="text-2xl font-bold">{summary.unclassifiedCount}件</p></div>
      <div className="col-span-2 rounded border bg-white p-4 md:col-span-4">
        <p className="text-sm text-gray-500">科目別トップ3</p>
        {summary.topCategories.length === 0 ? <p>まだありません。</p> : (
          <ol className="list-decimal pl-5">{summary.topCategories.map((item) => <li key={item.category}>{item.category}: {item.total.toLocaleString()}円</li>)}</ol>
        )}
      </div>
    </div>
  );
}
