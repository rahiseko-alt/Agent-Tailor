import { useEffect, useState, type FC } from 'react';
import type { EnrichedInvoice, MonthlySummary } from './lib/api.js';
import { ApiError, api, setToken, yen } from './lib/api.js';
import { StatusBadge } from './components/StatusBadge.js';
import { SummaryCards } from './components/SummaryCards.js';
import { InvoiceForm } from './components/InvoiceForm.js';
import { InvoicePreview } from './components/InvoicePreview.js';
import { FollowUpPanel } from './components/FollowUpPanel.js';
import { MailSettingsPanel } from './components/MailSettingsPanel.js';

export const App: FC = () => {
  const [invoices, setInvoices] = useState<EnrichedInvoice[]>([]);
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [selected, setSelected] = useState<EnrichedInvoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tokenRequired, setTokenRequired] = useState(false);
  const [tokenInput, setTokenInput] = useState('');

  const reload = async (): Promise<void> => {
    try {
      const [list, sum] = await Promise.all([api.list(), api.summary()]);
      setInvoices(list); setSummary(sum);
      setTokenRequired(false);
      setSelected((prev) => list.find((i) => i.id === prev?.id) ?? list[0] ?? null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setTokenRequired(true);
      else setError((e as Error).message);
    } finally { setLoading(false); }
  };
  useEffect(() => { void reload(); }, []);

  if (loading) return <main className="p-6">読み込んでいます。</main>;
  if (tokenRequired) return (
    <main className="p-6">
      <h1 className="mb-2 text-xl font-bold">アプリトークンが必要です</h1>
      <p className="mb-4 text-sm text-gray-600">サーバー起動時に表示されたログイン用トークンを下に入力してください。</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setToken(tokenInput.trim()); setLoading(true); void reload(); }}>
        <input className="w-96 rounded border px-2 py-1" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} placeholder="トークン" />
        <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">開く</button>
      </form>
    </main>
  );
  if (error) return <main className="p-6 text-red-600">エラー: {error}</main>;

  return (
    <main className="mx-auto max-w-5xl space-y-4 bg-gray-50 p-4">
      <header>
        <h1 className="text-2xl font-bold">請求と入金の自動フォロー</h1>
        <p className="text-sm text-gray-600">個人事業主向け業務改善システム 第1号。金額の端数は切り捨てです。</p>
        <button type="button" className="text-blue-600 underline"
          onClick={() => { void api.exportCsv().catch(() => setError('CSV出力に失敗しました')); }}>CSV出力（会計ソフト取込用）</button>
      </header>
      <SummaryCards summary={summary} />
      <MailSettingsPanel />
      <InvoiceForm onSubmit={async (body) => { await api.create(body); await reload(); }} />
      <section className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-bold">請求一覧</h2>
        {invoices.length === 0 ? <p className="text-gray-500">請求がありません。</p> : (
          <ul className="divide-y">
            {invoices.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center gap-2 py-2">
                <button type="button" className="font-semibold underline" onClick={() => setSelected(inv)}>{inv.clientName}</button>
                <StatusBadge status={inv.analysis.status} overdueDays={inv.analysis.overdueDays} />
                <span>{yen(inv.money.total)}</span>
                <span className="text-sm text-gray-500">期限 {inv.dueDate ?? '未設定'}</span>
                {inv.analysis.unpaid > 0 && (
                  <button type="button" className="rounded bg-green-600 px-2 py-1 text-sm text-white"
                    onClick={() => { void api.pay(inv.id, inv.analysis.unpaid).then(reload); }}>入金を記録（全額）</button>
                )}
                {!inv.sentAt && (
                  <button type="button" className="rounded bg-gray-600 px-2 py-1 text-sm text-white"
                    onClick={() => { void api.send(inv.id).then(reload); }}>送付済みにする</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {selected && (
        <>
          {selected.gaps.length > 0 && (
            <section className="rounded-lg border border-yellow-400 bg-yellow-50 p-4">
              <h3 className="font-bold">不足の警告（ギャップ）</h3>
              <ul className="list-disc pl-5">{selected.gaps.map((g) => <li key={g.code}>{g.message}</li>)}</ul>
            </section>
          )}
          <InvoicePreview invoice={selected} />
          <FollowUpPanel invoice={selected} onSent={() => { void reload(); }} />
        </>
      )}
    </main>
  );
};
