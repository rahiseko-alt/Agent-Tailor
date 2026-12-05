import type { ExpenseDto } from '../lib/api.js';

export interface ExpenseListProps {
  error: string | null;
  expenses: ExpenseDto[];
  loading: boolean;
  onDelete: (id: string) => void;
}

export function ExpenseList({ error, expenses, loading, onDelete }: ExpenseListProps) {
  if (loading) return <div className="rounded border bg-white p-4">経費を読み込んでいます。</div>;
  if (error) return <div className="rounded border bg-white p-4 text-red-700">経費の読み込みに失敗しました。{error}</div>;
  if (expenses.length === 0) return <div className="rounded border bg-white p-4">経費がまだありません。</div>;
  return (
    <table className="w-full rounded border bg-white text-sm">
      <thead><tr className="bg-gray-100"><th className="p-2 text-left">日付</th><th className="p-2 text-left">摘要</th><th className="p-2 text-left">支払先</th><th className="p-2 text-left">科目</th><th className="p-2 text-right">金額</th><th className="p-2 text-left">領収書</th><th className="p-2" /></tr></thead>
      <tbody>
        {expenses.map((expense) => (
          <tr key={expense.id} className={expense.category === '未分類' ? 'bg-red-50' : ''}>
            <td className="p-2">{expense.date ?? '未入力（要確認）'}</td>
            <td className="p-2">{expense.description}{expense.ocrText ? <details className="mt-1"><summary className="cursor-pointer text-xs text-blue-700">OCR原文を見る</summary><p className="whitespace-pre-wrap text-xs text-gray-600">{expense.ocrText}</p></details> : null}</td>
            <td className="p-2">{expense.payee || '—'}</td>
            <td className="p-2"><span className={expense.category === '未分類' ? 'rounded bg-red-600 px-2 py-1 text-white' : 'rounded bg-blue-100 px-2 py-1'}>{expense.category}</span>{expense.matchedRule ? <span className="block text-xs text-gray-500">{expense.matchedRule}</span> : null}</td>
            <td className="p-2 text-right">{expense.amount === null ? '未入力（要確認）' : `${expense.amount.toLocaleString()}円`}</td>
            <td className="p-2">{expense.hasReceipt ? 'あり' : 'なし'}</td>
            <td className="p-2"><button className="rounded border px-2 py-1" onClick={() => onDelete(expense.id)} type="button">削除</button></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
