import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, setAppToken, type CheckRecord, type StandardTerms } from './lib/api.js';
import { StandardsPanel } from './components/StandardsPanel.js';
import { AnalyzeForm } from './components/AnalyzeForm.js';
import { RecordCard } from './components/RecordCard.js';

export function App() {
  const [records, setRecords] = useState<CheckRecord[]>([]);
  const [standards, setStandards] = useState<StandardTerms | null>(null);
  const [error, setError] = useState('');
  const [needsToken, setNeedsToken] = useState(false);
  const [tokenInput, setTokenInput] = useState('');

  const load = useCallback(async () => {
    try {
      const [list, std] = await Promise.all([api.list(), api.getStandards()]);
      setRecords(list);
      setStandards(std);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setNeedsToken(true);
      setError(e instanceof Error ? e.message : '読み込みに失敗しました');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const replace = (updated: CheckRecord) =>
    setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));

  if (needsToken) {
    return (
      <main className="mx-auto max-w-md p-6">
        <h1 className="text-xl font-bold">トークンが必要です</h1>
        <p className="mt-2 text-sm text-gray-600">
          起動時に表示された「ログイン用トークン」を入力してください。
        </p>
        <div className="mt-4 flex gap-2">
          <input
            className="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="トークン"
          />
          <button
            type="button"
            className="rounded bg-blue-700 px-4 py-2 text-white"
            onClick={() => { setAppToken(tokenInput.trim()); setNeedsToken(false); void load(); }}
          >
            保存して開く
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-4 p-4">
      <header>
        <h1 className="text-2xl font-bold">受注前の契約チェック</h1>
        <p className="mt-1 text-sm text-gray-600">
          発注書や契約メモの文章を貼ると、条件を抜き出して表にし、書かれていない条件を「要確認」として出します。
          これは条件の抜けを出す道具で、法的な助言はしません。最終判断は自分で行ってください。
        </p>
      </header>

      {error && <p className="rounded bg-red-100 p-3 text-sm text-red-800">{error}</p>}

      <AnalyzeForm onCreated={(r) => setRecords((prev) => [r, ...prev])} />

      {standards && <StandardsPanel standards={standards} onSaved={setStandards} />}

      <section className="space-y-4">
        <h2 className="font-bold">チェック記録（{records.length}件）</h2>
        {records.length === 0 && <p className="text-sm text-gray-600">まだ記録がありません。上の欄に文章を貼ってチェックしてください。</p>}
        {records.map((record) => (
          <RecordCard
            key={record.id}
            record={record}
            onChanged={replace}
            onDeleted={(id) => setRecords((prev) => prev.filter((r) => r.id !== id))}
          />
        ))}
      </section>
    </main>
  );
}
