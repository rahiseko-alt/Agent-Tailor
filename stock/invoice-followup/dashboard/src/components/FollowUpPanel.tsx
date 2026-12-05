import { useEffect, useState, type FC } from 'react';
import type { EnrichedInvoice, FollowUp } from '../lib/api.js';
import { api } from '../lib/api.js';

export interface FollowUpPanelProps {
  invoice: EnrichedInvoice;
  onSent?: () => void;
}

const stages = [
  ['BEFORE_3', '期限3日前'], ['DUE_TODAY', '期限当日'], ['OVERDUE_7', '超過7日'], ['OVERDUE_14', '超過14日'],
] as const;

const stageLabel = (value: string): string => stages.find(([v]) => v === value)?.[1] ?? value;

export const FollowUpPanel: FC<FollowUpPanelProps> = ({ invoice, onSent }) => {
  const [stage, setStage] = useState<string>('BEFORE_3');
  const [format, setFormat] = useState<string>('email');
  const [result, setResult] = useState<FollowUp | null>(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendMessage, setSendMessage] = useState('');
  const [sendError, setSendError] = useState('');

  useEffect(() => {
    api.followUp(invoice.id, format, stage).then(setResult).catch((e: Error) => setError(e.message));
  }, [invoice.id, format, stage]);

  useEffect(() => { setConfirming(false); setSendMessage(''); setSendError(''); }, [invoice.id, stage, format]);

  const text = result ? (result.subject ? `件名: ${result.subject}\n\n${result.body}` : result.body) : '';
  const history = invoice.sendHistory ?? [];

  const doSend = async (): Promise<void> => {
    setSending(true); setSendError(''); setSendMessage('');
    try {
      const updated = await api.sendFollowUp(invoice.id, stage);
      const last = updated.sendHistory[updated.sendHistory.length - 1];
      setSendMessage(
        `送信しました（送信先: ${last?.to ?? ''}、段階: ${stageLabel(last?.stage ?? stage)}）`
        + (last?.previewUrl ? ` プレビュー: ${last.previewUrl}` : ''),
      );
      setConfirming(false);
      onSent?.();
    } catch (e) {
      setSendError((e as Error).message);
      setConfirming(false);
    } finally { setSending(false); }
  };

  return (
    <section className="rounded-lg border bg-white p-4 shadow-sm">
      <h3 className="mb-2 font-bold">フォロー文面（メールは確認画面を挟んで実送信できます。LINEはコピーのみです）</h3>
      <div className="mb-2 flex flex-wrap gap-2">
        <select value={stage} onChange={(e) => setStage(e.target.value)} className="rounded border p-1">
          {stages.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={format} onChange={(e) => setFormat(e.target.value)} className="rounded border p-1">
          <option value="email">メール形式</option><option value="line">LINE形式（短文・コピーのみ）</option>
        </select>
        <button type="button" className="rounded bg-blue-600 px-3 py-1 text-white" onClick={() => { void navigator.clipboard.writeText(text); }}>コピー</button>
        {format === 'email' && (
          <button type="button" className="rounded bg-red-600 px-3 py-1 text-white" onClick={() => { setConfirming(true); setSendError(''); setSendMessage(''); }}>
            メールで送信する
          </button>
        )}
      </div>
      {format === 'line' && (
        <p className="mb-2 text-sm text-gray-600">LINE形式は公式アカウント連携が無いため、コピーしてご自身で送信してください。</p>
      )}
      {error ? <p className="text-red-600">{error}</p> : (
        <textarea readOnly value={text} rows={10} className="w-full rounded border p-2 text-sm" placeholder="文面を生成しています。" />
      )}

      {confirming && format === 'email' && (
        <div className="mt-3 rounded border border-red-300 bg-red-50 p-3">
          <p className="font-bold">送信の確認</p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            <li>送信先: {invoice.clientContact ?? '（未登録）'}</li>
            <li>件名: {result?.subject ?? ''}</li>
            <li>段階: {stageLabel(stage)}</li>
          </ul>
          <p className="mt-1 text-sm">この内容で実際にメールを送信します。よろしいですか。</p>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={sending} className="rounded bg-red-600 px-3 py-1 text-white disabled:opacity-50"
              onClick={() => { void doSend(); }}>{sending ? '送信しています。' : '送信を確定する'}</button>
            <button type="button" disabled={sending} className="rounded bg-gray-500 px-3 py-1 text-white"
              onClick={() => setConfirming(false)}>やめる</button>
          </div>
        </div>
      )}
      {sendMessage && <p className="mt-2 text-sm text-green-700">{sendMessage}</p>}
      {sendError && <p className="mt-2 text-sm text-red-600">{sendError}</p>}

      <h4 className="mb-1 mt-4 font-bold">送信履歴</h4>
      {history.length === 0 ? <p className="text-sm text-gray-500">まだ送信履歴がありません。</p> : (
        <ul className="divide-y text-sm">
          {history.map((h) => (
            <li key={h.id} className="py-1">
              <span>{new Date(h.sentAt).toLocaleString('ja-JP')}</span>
              {' '}・<span>{stageLabel(h.stage)}</span>
              {' '}・<span>{h.to}</span>
              {' '}・<span>{h.subject}</span>
              {h.status === 'sending' && <> ・<span>送信中</span></>}
              {h.previewUrl && <> ・<a className="text-blue-600 underline" href={h.previewUrl} target="_blank" rel="noreferrer">プレビュー</a></>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
