import { useState } from 'react';
import { api, TERM_LABELS, type CheckRecord } from '../lib/api.js';

export function RecordCard({
  record,
  onChanged,
  onDeleted,
}: {
  record: CheckRecord;
  onChanged: (r: CheckRecord) => void;
  onDeleted: (id: string) => void;
}) {
  const [format, setFormat] = useState<'email' | 'short'>('email');
  const [note, setNote] = useState(record.decisionNote);
  const [copied, setCopied] = useState('');
  const mismatchKeys = new Set(record.mismatches.map((m) => m.key));

  const draftText = format === 'email'
    ? `件名: ${record.questions.email.subject}\n\n${record.questions.email.body}`
    : record.questions.short;

  const copyDraft = async () => {
    await navigator.clipboard.writeText(draftText);
    setCopied('コピーしました。送信はしていません。');
  };

  const decide = async () => {
    onChanged(await api.decide(record.id, note));
  };

  const recheck = async () => {
    onChanged(await api.recheck(record.id));
  };

  const remove = async () => {
    if (!window.confirm(`「${record.title}」の記録を消します。よろしいですか？`)) return;
    await api.remove(record.id);
    onDeleted(record.id);
  };

  return (
    <article className="rounded border border-gray-300 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-bold">{record.title}</h3>
          <p className="text-sm text-gray-600">
            {record.clientName || '相手の名前なし'} ／ {record.createdAt.slice(0, 10)} ／ 状態: {record.status === 'decided' ? '条件を記録済み（受注）' : 'チェック中'}
          </p>
        </div>
        <div className="flex gap-2 text-sm">
          <button type="button" className="rounded border border-gray-400 px-3 py-1" onClick={recheck}>再チェック</button>
          <button type="button" className="rounded border border-red-400 px-3 py-1 text-red-700" onClick={remove}>消す</button>
        </div>
      </div>

      <table className="mt-3 w-full border-collapse text-sm">
        <thead>
          <tr className="bg-gray-100 text-left">
            <th className="border border-gray-300 px-2 py-1">条件</th>
            <th className="border border-gray-300 px-2 py-1">書かれている内容</th>
            <th className="border border-gray-300 px-2 py-1">判定</th>
          </tr>
        </thead>
        <tbody>
          {record.terms.map((term) => (
            <tr key={term.key}>
              <td className="border border-gray-300 px-2 py-1 font-medium">{TERM_LABELS[term.key]}</td>
              <td className="border border-gray-300 px-2 py-1">{term.found ? term.value : '（書かれていません）'}</td>
              <td className="border border-gray-300 px-2 py-1">
                {(!term.found || term.uncertain) && <span className="rounded bg-yellow-200 px-2 py-0.5">要確認</span>}
                {term.found && !term.uncertain && mismatchKeys.has(term.key) && <span className="rounded bg-red-200 px-2 py-0.5">標準と違いあり</span>}
                {term.found && !term.uncertain && !mismatchKeys.has(term.key) && <span className="rounded bg-green-200 px-2 py-0.5">書かれている</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {record.mismatches.length > 0 && (
        <div className="mt-3 rounded bg-red-50 p-3 text-sm">
          <p className="font-bold">標準条件との違い</p>
          <ul className="list-inside list-disc">
            {record.mismatches.map((m) => (
              <li key={m.key}>{TERM_LABELS[m.key]}: 書面は「{m.contractValue}」、標準は「{m.standardValue}」。{m.note}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-3 rounded bg-gray-50 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-bold">相手へ確かめる文の下書き（送信はしません）</p>
          <select className="rounded border border-gray-300 px-2 py-1 text-sm" value={format}
            onChange={(e) => setFormat(e.target.value as 'email' | 'short')}>
            <option value="email">メール形式</option>
            <option value="short">短い形式（LINEなど）</option>
          </select>
          <button type="button" className="rounded border border-gray-400 px-3 py-1 text-sm" onClick={copyDraft}>文面をコピーする</button>
          {copied && <span className="text-sm text-green-700">{copied}</span>}
        </div>
        <pre className="mt-2 whitespace-pre-wrap rounded border border-gray-200 bg-white p-3 text-sm">{draftText}</pre>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <input className="min-w-64 flex-1 rounded border border-gray-300 px-2 py-1" value={note}
          placeholder="決まった条件のメモ（例: 修正2回・支払30日で合意）" onChange={(e) => setNote(e.target.value)} />
        <button type="button" className="rounded bg-blue-700 px-4 py-2 text-white" onClick={decide}>この条件で記録する（受注）</button>
        {record.decisionNote && <span className="text-gray-600">記録済みのメモ: {record.decisionNote}</span>}
      </div>
    </article>
  );
}
