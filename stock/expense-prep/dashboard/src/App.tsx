import { useCallback, useEffect, useState } from 'react';
import { CsvImportForm } from './components/CsvImportForm.js';
import { ExpenseForm } from './components/ExpenseForm.js';
import { ExpenseList } from './components/ExpenseList.js';
import { GapPanel } from './components/GapPanel.js';
import { JournalPreview } from './components/JournalPreview.js';
import { PhotoUploadForm } from './components/PhotoUploadForm.js';
import { SummaryCards } from './components/SummaryCards.js';
import { api, AuthRequiredError, hasToken, loadStoredToken, setToken } from './lib/api.js';
import type { ExpenseDto, GapDto, JournalViewDto, MonthlySummaryDto } from './lib/api.js';

export function App() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [expenses, setExpenses] = useState<ExpenseDto[]>([]);
  const [gaps, setGaps] = useState<GapDto[]>([]);
  const [journal, setJournal] = useState<JournalViewDto[]>([]);
  const [summary, setSummary] = useState<MonthlySummaryDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsToken, setNeedsToken] = useState(() => { loadStoredToken(); return !hasToken(); });
  const [tokenInput, setTokenInput] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [expenseList, gapList, journalList, summaryData] = await Promise.all([
        api.getExpenses(), api.getGaps(), api.getJournal(month), api.getSummary(month),
      ]);
      setExpenses(expenseList); setGaps(gapList); setJournal(journalList); setSummary(summaryData);
    } catch (err) {
      if (err instanceof AuthRequiredError) { setNeedsToken(true); return; }
      setError(err instanceof Error ? err.message : '読み込みに失敗しました');
    } finally { setLoading(false); }
  }, [month]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function remove(id: string) {
    await api.deleteExpense(id);
    await refresh();
  }

  if (needsToken) {
    return (
      <main className="mx-auto max-w-md space-y-4 bg-gray-50 p-4">
        <h1 className="text-2xl font-bold">領収書・経費の仕訳準備</h1>
        <form
          className="space-y-3 rounded border bg-white p-4"
          onSubmit={(event) => {
            event.preventDefault();
            setToken(tokenInput.trim());
            setNeedsToken(false);
            void refresh();
          }}
        >
          <p className="text-sm text-gray-600">サーバーの起動ログに出る「ログイン用トークン」を入力してください。</p>
          <label className="block text-sm">トークン<input className="mt-1 w-full rounded border p-2" onChange={(e) => setTokenInput(e.target.value)} value={tokenInput} /></label>
          <button className="rounded bg-blue-600 px-4 py-2 text-white" type="submit">開く</button>
        </form>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-4 bg-gray-50 p-4">
      <header>
        <h1 className="text-2xl font-bold">領収書・経費の仕訳準備</h1>
        <p className="text-sm text-gray-600">金額の端数は切り捨てで統一しています。仕訳はあくまで下書きです。</p>
        <label className="mt-2 block text-sm">対象月<input className="ml-2 rounded border p-2" onChange={(e) => setMonth(e.target.value)} type="month" value={month} /></label>
      </header>
      <SummaryCards error={error} loading={loading} summary={summary} />
      <GapPanel error={error} gaps={gaps} loading={loading} />
      <div className="grid gap-4 md:grid-cols-2">
        <ExpenseForm onCreated={() => void refresh()} />
        <CsvImportForm onImported={() => void refresh()} />
        <PhotoUploadForm onUploaded={() => void refresh()} />
      </div>
      <ExpenseList error={error} expenses={expenses} loading={loading} onDelete={(id) => void remove(id)} />
      <JournalPreview error={error} journal={journal} loading={loading} />
    </main>
  );
}
