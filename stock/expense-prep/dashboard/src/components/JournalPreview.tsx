import { downloadFile } from '../lib/api.js';
import type { JournalViewDto } from '../lib/api.js';

export interface JournalPreviewProps {
  error: string | null;
  journal: JournalViewDto[];
  loading: boolean;
}

export function JournalPreview({ error, journal, loading }: JournalPreviewProps) {
  if (loading) return <div className="rounded border bg-white p-4">仕訳を読み込んでいます。</div>;
  if (error) return <div className="rounded border bg-white p-4 text-red-700">仕訳の読み込みに失敗しました。{error}</div>;
  if (journal.length === 0) return <div className="rounded border bg-white p-4">仕訳がまだありません。</div>;
  return (
    <div className="rounded border bg-white p-4">
      <h2 className="font-bold">仕訳プレビュー（下書き）</h2>
      <table className="mt-2 w-full text-sm">
        <thead><tr className="bg-gray-100"><th className="p-2 text-left">日付</th><th className="p-2 text-left">摘要</th><th className="p-2 text-left">借方</th><th className="p-2 text-right">借方金額</th><th className="p-2 text-left">貸方</th><th className="p-2 text-right">貸方金額</th></tr></thead>
        <tbody>{journal.map((entry) => (
          <tr key={entry.expenseId}><td className="p-2">{entry.date}</td><td className="p-2">{entry.description}</td><td className="p-2">{entry.debitAccount}</td><td className="p-2 text-right">{entry.debitAmount.toLocaleString()}円</td><td className="p-2">{entry.creditAccount}</td><td className="p-2 text-right">{entry.creditAmount.toLocaleString()}円</td></tr>
        ))}</tbody>
      </table>
      <button className="mt-3 inline-block rounded bg-blue-600 px-4 py-2 text-white" onClick={() => void downloadFile('/api/expenses/export/csv', 'journal.csv')} type="button">CSVで出力する</button>
    </div>
  );
}
