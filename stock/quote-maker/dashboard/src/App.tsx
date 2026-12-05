import { useEffect, useState, type FC } from 'react';
import type { BusinessProfile, EnrichedQuote, MonthlySummary } from './lib/api.js';
import { ApiError, api, downloadFile, setToken, yen } from './lib/api.js';
import { StatusBadge } from './components/StatusBadge.js';
import { SummaryCards } from './components/SummaryCards.js';
import { ProfilePanel } from './components/ProfilePanel.js';
import { QuoteForm } from './components/QuoteForm.js';
import { QuotePreview } from './components/QuotePreview.js';

export const App: FC = () => {
  const [quotes, setQuotes] = useState<EnrichedQuote[]>([]);
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [selected, setSelected] = useState<EnrichedQuote | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tokenRequired, setTokenRequired] = useState(false);
  const [tokenInput, setTokenInput] = useState('');

  const reload = async (): Promise<void> => {
    try {
      const [list, sum, prof] = await Promise.all([api.list(), api.summary(), api.getProfile()]);
      setQuotes(list); setSummary(sum); setProfile(prof);
      setTokenRequired(false);
      setSelected((prev) => list.find((q) => q.id === prev?.id) ?? list[0] ?? null);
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
      <p className="mb-4 text-sm text-gray-600">サーバー起動時に表示された「ログイン用トークン」を、下に入力してください。</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setToken(tokenInput.trim()); setLoading(true); void reload(); }}>
        <input className="w-96 rounded border px-2 py-1" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} placeholder="トークン" />
        <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">開く</button>
      </form>
    </main>
  );
  if (error) return <main className="p-6 text-red-600">エラー: {error}</main>;

  const remove = async (q: EnrichedQuote): Promise<void> => {
    // Irreversible action: always confirm on screen first (quality rule 3).
    if (!window.confirm(`「${q.title}」（${q.clientName}）を削除します。元に戻せません。よろしいですか？`)) return;
    await api.remove(q.id);
    await reload();
  };

  return (
    <main className="mx-auto max-w-5xl space-y-4 bg-gray-50 p-4">
      <header>
        <h1 className="text-2xl font-bold">見積作成</h1>
        <p className="text-sm text-gray-600">個人事業主向け業務改善システム。金額の端数は切り捨てです。この画面から外部へ送信はしません。</p>
        <button type="button" className="text-blue-600 underline" onClick={() => { void downloadFile('/api/quotes/export/csv', 'quotes.csv'); }}>CSV出力（見積の一覧）</button>
      </header>
      <SummaryCards summary={summary} />
      <ProfilePanel onSaved={() => { void reload(); }} />
      <QuoteForm defaultValidDays={profile?.defaultValidDays ?? 14} onSubmit={async (body) => { await api.create(body); await reload(); }} />
      <section className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-bold">見積一覧</h2>
        {quotes.length === 0 ? <p className="text-gray-500">見積がありません。</p> : (
          <ul className="divide-y">
            {quotes.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center gap-2 py-2">
                <button type="button" className="font-semibold underline" onClick={() => setSelected(q)}>{q.clientName}</button>
                <span className="text-sm">{q.title}</span>
                <StatusBadge status={q.analysis.status} daysLeft={q.analysis.daysLeft} />
                <span>{yen(q.money.total)}</span>
                <span className="text-sm text-gray-500">有効期限 {q.validUntil ?? '未設定'}</span>
                {q.analysis.status === 'DRAFT' && (
                  <button type="button" className="rounded bg-gray-600 px-2 py-1 text-sm text-white"
                    onClick={() => { void api.send(q.id).then(reload); }}>送付済みにする</button>
                )}
                {(q.analysis.status === 'SENT' || q.analysis.status === 'DRAFT') && (
                  <>
                    <button type="button" className="rounded bg-green-600 px-2 py-1 text-sm text-white"
                      onClick={() => { void api.respond(q.id, 'ACCEPTED').then(reload); }}>承諾を記録</button>
                    <button type="button" className="rounded bg-red-600 px-2 py-1 text-sm text-white"
                      onClick={() => { void api.respond(q.id, 'DECLINED').then(reload); }}>辞退を記録</button>
                  </>
                )}
                {q.analysis.status === 'ACCEPTED' && (
                  <button type="button" className="rounded bg-blue-600 px-2 py-1 text-sm text-white" onClick={() => { void downloadFile(`/api/quotes/${q.id}/export/invoice-csv`, 'quote-for-invoice.csv'); }}>請求用CSV</button>
                )}
                <button type="button" className="text-sm text-red-600 underline" onClick={() => { void remove(q); }}>削除</button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {selected && (
        <>
          {selected.gaps.length > 0 && (
            <section className="rounded-lg border border-yellow-400 bg-yellow-50 p-4">
              <h3 className="font-bold">不足の警告（要確認）</h3>
              <ul className="list-disc pl-5">{selected.gaps.map((g) => <li key={g.code}>{g.message}</li>)}</ul>
            </section>
          )}
          <QuotePreview quote={selected} profile={profile} />
        </>
      )}
    </main>
  );
};
