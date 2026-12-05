import { useState } from 'react';
import { api } from '../lib/api.js';

export interface CsvImportFormProps {
  onImported: () => void;
}

export function CsvImportForm({ onImported }: CsvImportFormProps) {
  const [csvText, setCsvText] = useState('2026-12-01,携帯電話の料金,9800,携帯会社');
  const [message, setMessage] = useState('');
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    try {
      const result = await api.importCsv(csvText);
      setMessage(`${result.imported.length}件を取り込みました。見送り${result.skipped.length}件（重複${result.duplicateCount}件）。${result.warnings.join(' ')}`);
      onImported();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '取込に失敗しました');
    }
  }
  return (
    <form className="space-y-3 rounded border bg-white p-4" onSubmit={submit}>
      <h2 className="font-bold">CSV取込（銀行明細）</h2>
      <p className="text-sm text-gray-600">1行に「日付,摘要,金額,支払先」の4列を貼り付けてください。科目は自動提案します。</p>
      <textarea className="w-full rounded border p-2" onChange={(e) => setCsvText(e.target.value)} rows={5} value={csvText} />
      <button className="rounded bg-blue-600 px-4 py-2 text-white" type="submit">取り込む</button>
      {message ? <p className="text-sm">{message}</p> : null}
    </form>
  );
}
