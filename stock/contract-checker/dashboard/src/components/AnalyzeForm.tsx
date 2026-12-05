import { useState } from 'react';
import { api, SAMPLE_FULL, SAMPLE_SHORT, type CheckRecord } from '../lib/api.js';

export function AnalyzeForm({ onCreated }: { onCreated: (r: CheckRecord) => void }) {
  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    try {
      const record = await api.analyze({ title, clientName, sourceText });
      onCreated(record);
      setTitle('');
      setClientName('');
      setSourceText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'チェックに失敗しました。件名と文章を入れてください。');
    }
  };

  return (
    <section className="rounded border border-gray-300 bg-white p-4">
      <h2 className="mb-3 font-bold">発注書・契約メモを貼ってチェックする</h2>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block text-sm">
          件名（仕事の名前）
          <input className="mt-1 w-full rounded border border-gray-300 px-2 py-1" value={title}
            placeholder="例: ホームページ制作の発注書" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="block text-sm">
          相手の名前
          <input className="mt-1 w-full rounded border border-gray-300 px-2 py-1" value={clientName}
            placeholder="例: 株式会社あおぞら商店" onChange={(e) => setClientName(e.target.value)} />
        </label>
      </div>
      <label className="mt-3 block text-sm">
        発注書・契約メモの文章
        <textarea className="mt-1 h-40 w-full rounded border border-gray-300 px-2 py-1" value={sourceText}
          placeholder="メールや書面の文章をそのまま貼ってください" onChange={(e) => setSourceText(e.target.value)} />
      </label>
      <div className="mt-2 flex flex-wrap gap-2 text-sm">
        <button type="button" className="rounded border border-gray-400 px-3 py-1"
          onClick={() => { setTitle('ホームページ制作の発注書'); setClientName('株式会社あおぞら商店'); setSourceText(SAMPLE_FULL); }}>
          見本を入れる（条件がそろった文章）
        </button>
        <button type="button" className="rounded border border-gray-400 px-3 py-1"
          onClick={() => { setTitle('チラシ制作の相談メモ'); setClientName('合同会社みなとデザイン室'); setSourceText(SAMPLE_SHORT); }}>
          見本を入れる（抜けが多い文章）
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <button type="button" onClick={submit} className="mt-3 rounded bg-blue-700 px-4 py-2 text-white">条件をチェックする</button>
    </section>
  );
}
