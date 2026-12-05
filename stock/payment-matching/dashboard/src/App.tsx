import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError, api, downloadCsv, setToken, yen,
  type BankEntry, type MatchRunResult, type NormalizationRule, type Receivable, type StoreData,
} from './lib/api.js';

function StatusBadge({ status }: { status: 'matched' | 'unpaid' | 'review' }) {
  const styles = {
    matched: 'bg-green-100 text-green-800',
    unpaid: 'bg-gray-200 text-gray-700',
    review: 'bg-amber-100 text-amber-800',
  } as const;
  const labels = { matched: '消込済み', unpaid: '未消込', review: '要確認' } as const;
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${styles[status]}`}>{labels[status]}</span>;
}

export function App() {
  const [data, setData] = useState<StoreData | null>(null);
  const [result, setResult] = useState<MatchRunResult | null>(null);
  const [rules, setRules] = useState<NormalizationRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [tokenRequired, setTokenRequired] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [mapBankName, setMapBankName] = useState('');
  const [mapClientName, setMapClientName] = useState('');
  const bankFileRef = useRef<HTMLInputElement>(null);
  const receivableFileRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    try {
      const [d, r] = await Promise.all([api.getData(), api.rules()]);
      setData(d);
      setRules(r);
      setTokenRequired(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setTokenRequired(true);
      else setError('読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const runMatching = useCallback(async () => {
    setError('');
    try {
      setResult(await api.run());
    } catch {
      setError('消込の実行に失敗しました');
    }
  }, []);

  const importFile = async (kind: 'bank' | 'receivables', file: File) => {
    const label = kind === 'bank' ? '入金明細' : '売掛一覧';
    if (!window.confirm(`今の${label}を、選んだCSVの内容に置き換えます。よろしいですか？`)) return;
    setError('');
    try {
      const text = await file.text();
      const res = kind === 'bank' ? await api.importBank(text) : await api.importReceivables(text);
      const skippedNote = res.skipped.length > 0
        ? `（読み込めなかった行: ${res.skipped.map((s) => `${s.row}行目 ${s.reason}`).join('、')}）`
        : '';
      setNotice(`${label}を${res.imported}件読み込みました${skippedNote}`);
      setResult(null);
      await reload();
    } catch {
      setError(`${label}の読み込みに失敗しました`);
    }
  };

  const resetSample = async () => {
    if (!window.confirm('見本データに戻します。今のデータは置き換わります。よろしいですか？')) return;
    setError('');
    try {
      await api.reset();
      setResult(null);
      setNotice('見本データに戻しました');
      await reload();
    } catch {
      setError('見本データへの復元に失敗しました');
    }
  };

  const saveMapping = async (bankName: string, clientName: string) => {
    if (!bankName || !clientName) return;
    setError('');
    try {
      await api.addMapping(bankName, clientName);
      setNotice(`名寄せ対応表に「${bankName} → ${clientName}」を保存しました`);
      setMapBankName('');
      await reload();
      await runMatching();
    } catch {
      setError('名寄せ対応表の保存に失敗しました');
    }
  };

  const receivableById = useMemo(
    () => new Map((data?.receivables ?? []).map((r) => [r.id, r])),
    [data],
  );
  const entryById = useMemo(
    () => new Map((data?.bankEntries ?? []).map((e) => [e.id, e])),
    [data],
  );
  const clientNames = useMemo(
    () => [...new Set((data?.receivables ?? []).map((r) => r.clientName))],
    [data],
  );

  if (loading) return <div className="p-8 text-gray-600">読み込み中…</div>;

  if (tokenRequired) return (
    <div className="mx-auto max-w-xl p-8">
      <h1 className="mb-2 text-xl font-bold">入金消込・名寄せ</h1>
      <p className="mb-4 text-sm text-gray-600">サーバー起動時に表示された「ログイン用トークン」の文字列を、下に入力してください。</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setToken(tokenInput.trim()); setLoading(true); void reload(); }}>
        <input className="w-96 rounded border px-2 py-1" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} placeholder="トークン" />
        <button className="rounded bg-blue-600 px-4 py-1 text-white" type="submit">開く</button>
      </form>
    </div>
  );

  const summary = result?.summary;
  const matchedRows = result?.receivables.filter((m) => m.status === 'matched') ?? [];
  const reviewReceivables = result?.receivables.filter((m) => m.status === 'review') ?? [];
  const reviewEntries = result?.bankEntries.filter((m) => m.status === 'review') ?? [];
  const unpaidRows = result?.receivables.filter((m) => m.status === 'unpaid') ?? [];
  const entryText = (e: BankEntry) => `${e.date} ${e.name} ${yen(e.amount)}`;
  const receivableText = (r: Receivable) => `${r.clientName} ${yen(r.amount)}（期限 ${r.dueDate}）`;

  return (
    <div className="mx-auto max-w-5xl p-6">
      <h1 className="text-2xl font-bold">入金消込・名寄せ</h1>
      <p className="mt-1 text-sm text-gray-600">
        銀行の入金明細と売掛一覧を突き合わせ、消込結果を出します。金額や名前が自動で決められないものは「要確認」として理由付きで残します。
      </p>

      {notice && <div className="mt-4 rounded bg-blue-50 px-4 py-2 text-sm text-blue-800">{notice}</div>}
      {error && <div className="mt-4 rounded bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}

      <section className="mt-6 rounded border p-4">
        <h2 className="font-bold">1. データの読み込み</h2>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <span>銀行の入金明細CSV（{data?.bankEntries.length ?? 0}件）</span>
          <button className="rounded border px-3 py-1" onClick={() => bankFileRef.current?.click()}>CSVを選ぶ</button>
          <input ref={bankFileRef} type="file" accept=".csv,text/csv" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile('bank', f); e.target.value = ''; }} />
          <span>売掛一覧CSV（{data?.receivables.length ?? 0}件）</span>
          <button className="rounded border px-3 py-1" onClick={() => receivableFileRef.current?.click()}>CSVを選ぶ</button>
          <input ref={receivableFileRef} type="file" accept=".csv,text/csv" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile('receivables', f); e.target.value = ''; }} />
          <button className="rounded border px-3 py-1" onClick={() => void resetSample()}>見本データに戻す</button>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <h3 className="text-sm font-bold">売掛一覧</h3>
            <table className="mt-1 w-full text-sm">
              <thead><tr className="text-left text-gray-500"><th className="py-1">取引先</th><th>請求金額</th><th>期限</th><th>請求番号</th></tr></thead>
              <tbody>
                {(data?.receivables ?? []).map((r) => (
                  <tr key={r.id} className="border-t"><td className="py-1">{r.clientName}</td><td>{yen(r.amount)}</td><td>{r.dueDate}</td><td>{r.invoiceNumber ?? ''}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h3 className="text-sm font-bold">入金明細</h3>
            <table className="mt-1 w-full text-sm">
              <thead><tr className="text-left text-gray-500"><th className="py-1">日付</th><th>名義</th><th>金額</th></tr></thead>
              <tbody>
                {(data?.bankEntries ?? []).map((e) => (
                  <tr key={e.id} className="border-t"><td className="py-1">{e.date}</td><td>{e.name}</td><td>{yen(e.amount)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="mt-6 rounded border p-4">
        <h2 className="font-bold">2. 消込の実行</h2>
        <button className="mt-3 rounded bg-blue-600 px-5 py-2 text-white" onClick={() => void runMatching()}>消込を実行する</button>
        {summary && (
          <>
            <div className="mt-4 grid grid-cols-3 gap-3 text-center">
              <div className="rounded bg-green-50 p-3"><div className="text-sm text-gray-600">消込済み</div><div className="text-lg font-bold">{summary.matchedCount}件・{yen(summary.matchedAmount)}</div></div>
              <div className="rounded bg-gray-100 p-3"><div className="text-sm text-gray-600">未消込</div><div className="text-lg font-bold">{summary.unpaidCount}件・{yen(summary.unpaidAmount)}</div></div>
              <div className="rounded bg-amber-50 p-3"><div className="text-sm text-gray-600">要確認</div><div className="text-lg font-bold">{summary.reviewCount + reviewEntries.length}件</div></div>
            </div>
            <div className="mt-3 flex gap-4 text-sm">
              <button className="text-blue-600 underline" onClick={() => { void downloadCsv('/api/export/csv?kind=matched', 'payment-matching-matched.csv').catch(() => setError('CSVの出力に失敗しました')); }}>消込済みCSV</button>
              <button className="text-blue-600 underline" onClick={() => { void downloadCsv('/api/export/csv?kind=unpaid', 'payment-matching-unpaid.csv').catch(() => setError('CSVの出力に失敗しました')); }}>未消込CSV</button>
              <button className="text-blue-600 underline" onClick={() => { void downloadCsv('/api/export/csv?kind=review', 'payment-matching-review.csv').catch(() => setError('CSVの出力に失敗しました')); }}>要確認CSV</button>
            </div>

            <h3 className="mt-5 font-bold">消込済み</h3>
            <table className="mt-1 w-full text-sm">
              <thead><tr className="text-left text-gray-500"><th className="py-1">取引先</th><th>請求金額</th><th>入金</th><th>状態</th></tr></thead>
              <tbody>
                {matchedRows.map((m) => {
                  const r = receivableById.get(m.receivableId);
                  if (!r) return null;
                  return (
                    <tr key={m.receivableId} className="border-t">
                      <td className="py-1">{r.clientName}{m.viaMapping ? '（対応表）' : ''}</td>
                      <td>{yen(r.amount)}</td>
                      <td>{m.bankEntryIds.map((id) => entryById.get(id)).filter(Boolean).map((e) => entryText(e as BankEntry)).join('、')}</td>
                      <td><StatusBadge status="matched" /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <h3 className="mt-5 font-bold">要確認（自動では確定しません）</h3>
            <table className="mt-1 w-full text-sm">
              <thead><tr className="text-left text-gray-500"><th className="py-1">対象</th><th>理由</th><th>差額</th></tr></thead>
              <tbody>
                {reviewReceivables.map((m) => {
                  const r = receivableById.get(m.receivableId);
                  if (!r) return null;
                  return (
                    <tr key={m.receivableId} className="border-t">
                      <td className="py-1">{receivableText(r)}</td>
                      <td>{m.reason ?? ''}</td>
                      <td>{m.difference !== undefined ? yen(m.difference) : ''}</td>
                    </tr>
                  );
                })}
                {reviewEntries.map((m) => {
                  const e = entryById.get(m.bankEntryId);
                  if (!e) return null;
                  return (
                    <tr key={m.bankEntryId} className="border-t">
                      <td className="py-1">入金: {entryText(e)}</td>
                      <td>{m.reason ?? ''}</td>
                      <td>
                        <span className="flex items-center gap-2">
                          <select className="rounded border px-1 py-0.5" defaultValue="" id={`map-client-${e.id}`}>
                            <option value="">取引先を選ぶ</option>
                            {clientNames.map((name) => <option key={name} value={name}>{name}</option>)}
                          </select>
                          <button className="rounded border px-2 py-0.5" onClick={() => {
                            const sel = document.getElementById(`map-client-${e.id}`) as HTMLSelectElement | null;
                            if (sel && sel.value) void saveMapping(e.name, sel.value);
                          }}>対応表に登録</button>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <h3 className="mt-5 font-bold">未消込</h3>
            <table className="mt-1 w-full text-sm">
              <thead><tr className="text-left text-gray-500"><th className="py-1">取引先</th><th>請求金額</th><th>期限</th><th>状態</th></tr></thead>
              <tbody>
                {unpaidRows.map((m) => {
                  const r = receivableById.get(m.receivableId);
                  if (!r) return null;
                  return (
                    <tr key={m.receivableId} className="border-t">
                      <td className="py-1">{r.clientName}</td><td>{yen(r.amount)}</td><td>{r.dueDate}</td>
                      <td><StatusBadge status="unpaid" /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </section>

      <section className="mt-6 rounded border p-4">
        <h2 className="font-bold">3. 名寄せ対応表</h2>
        <p className="mt-1 text-sm text-gray-600">銀行の名義と取引先の対応を覚えておくと、次回から自動で結び付きます。</p>
        <table className="mt-2 w-full text-sm">
          <thead><tr className="text-left text-gray-500"><th className="py-1">銀行の名義</th><th>取引先</th><th></th></tr></thead>
          <tbody>
            {(data?.mappings ?? []).map((m) => (
              <tr key={m.id} className="border-t">
                <td className="py-1">{m.bankName}</td><td>{m.clientName}</td>
                <td><button className="text-red-600 underline" onClick={() => { void api.deleteMapping(m.id).then(() => reload()); }}>削除</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <form className="mt-3 flex flex-wrap gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); void saveMapping(mapBankName.trim(), mapClientName); }}>
          <input className="rounded border px-2 py-1" placeholder="銀行の名義" value={mapBankName} onChange={(e) => setMapBankName(e.target.value)} />
          <select className="rounded border px-2 py-1" value={mapClientName} onChange={(e) => setMapClientName(e.target.value)}>
            <option value="">取引先を選ぶ</option>
            {clientNames.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <button className="rounded bg-blue-600 px-3 py-1 text-white" type="submit">追加する</button>
        </form>
      </section>

      <section className="mt-6 rounded border p-4">
        <h2 className="font-bold">名前の正規化の規則</h2>
        <p className="mt-1 text-sm text-gray-600">入金名義と取引先名は、次の規則でそろえてから比べています。</p>
        <ul className="mt-2 space-y-2 text-sm">
          {rules.map((rule) => (
            <li key={rule.id}>
              <span className="font-medium">{rule.label}</span>: {rule.description}
              <span className="text-gray-500"> 例: {rule.example}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
