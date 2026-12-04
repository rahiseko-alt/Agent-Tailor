import type { GapDto } from '../lib/api.js';

export interface GapPanelProps {
  error: string | null;
  gaps: GapDto[];
  loading: boolean;
}

export function GapPanel({ error, gaps, loading }: GapPanelProps) {
  if (loading) return <div className="rounded border bg-white p-4">不足を確認しています。</div>;
  if (error) return <div className="rounded border bg-white p-4 text-red-700">不足の確認に失敗しました。{error}</div>;
  if (gaps.length === 0) return <div className="rounded border bg-white p-4">不足はありません。</div>;
  return (
    <div className="rounded border border-amber-300 bg-amber-50 p-4">
      <h2 className="font-bold">不足の警告（{gaps.length}件）</h2>
      <ul className="list-disc pl-5">{gaps.map((gap, index) => <li key={`${gap.expenseId}-${gap.type}-${index}`}>{gap.message}</li>)}</ul>
    </div>
  );
}
