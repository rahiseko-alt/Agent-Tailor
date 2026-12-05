import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../lib/api.js';
import type { PhotoUploadDto } from '../lib/api.js';

export interface PhotoUploadFormProps {
  onUploaded: () => void;
}

export function PhotoUploadForm({ onUploaded }: PhotoUploadFormProps) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<PhotoUploadDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) { setError('写真を選んでください'); return; }
    setSending(true);
    setError(null);
    setResult(null);
    try {
      const data = await api.uploadPhoto(file);
      setResult(data);
      onUploaded();
    } catch (err) {
      setError(err instanceof Error ? err.message : '写真の読み取りに失敗しました');
    } finally { setSending(false); }
  }

  return (
    <form className="space-y-2 rounded border bg-white p-4" onSubmit={(e) => void submit(e)}>
      <h2 className="font-bold">領収書の写真から登録（OCR）</h2>
      <p className="text-sm text-gray-600">領収書の写真を選んで送ると、日付・金額・支払先を読み取り、勘定科目を提案して下書き登録します。読み取りには少し時間がかかります。</p>
      <input accept="image/*" className="w-full rounded border p-2" onChange={(e) => setFile(e.target.files?.[0] ?? null)} type="file" />
      <button className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50" disabled={sending} type="submit">{sending ? '読み取り中…' : '写真を送る'}</button>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {result ? (
        <div className="rounded bg-blue-50 p-2 text-sm">
          <p>登録しました。日付: {result.expense.date ?? '未入力（要確認）'}、金額: {result.expense.amount === null ? '未入力（要確認）' : `${result.expense.amount.toLocaleString()}円`}、支払先: {result.expense.payee || '（取れませんでした）'}、科目: {result.expense.category}</p>
          {result.gaps.length > 0 ? <p className="text-red-700">確認が必要です: {result.gaps.map((g) => g.message).join('、')}</p> : null}
        </div>
      ) : null}
    </form>
  );
}
