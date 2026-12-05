import { useCallback, useEffect, useState } from 'react';
import {
  ApiError, api, getToken, setToken,
  type FilingRule, type PlanItem, type StoreData,
} from './lib/api.js';

function StatusBadge({ status }: { status: 'ready' | 'review' }) {
  if (status === 'ready') {
    return <span className="inline-block rounded bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">実行できます</span>;
  }
  return <span className="inline-block rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">要確認</span>;
}

export function App() {
  const [data, setData] = useState<StoreData | null>(null);
  const [plan, setPlan] = useState<PlanItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [tokenRequired, setTokenRequired] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [ruleName, setRuleName] = useState('');
  const [ruleKeywords, setRuleKeywords] = useState('');
  const [ruleDocType, setRuleDocType] = useState('');
  const [ruleFolder, setRuleFolder] = useState('{年月}/{種別}');

  const reload = useCallback(async () => {
    try {
      const [d, p] = await Promise.all([api.getData(), api.preview()]);
      setData(d);
      setPlan(p);
      setSelected(new Set(p.filter((item) => item.status === 'ready').map((item) => item.fileName)));
      setTokenRequired(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setTokenRequired(true);
      else setError('読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const toggle = (fileName: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(fileName)) next.delete(fileName);
      else next.add(fileName);
      return next;
    });
  };

  const execute = async () => {
    const files = plan.filter((item) => item.status === 'ready' && selected.has(item.fileName)).map((item) => item.fileName);
    if (files.length === 0) return;
    if (!window.confirm(`${files.length}件のファイルを、新しい名前で仕分け先へ移動します。よろしいですか？`)) return;
    setError('');
    try {
      const result = await api.execute(files);
      const skipped = result.results.filter((r) => !r.moved);
      setNotice(`${result.movedCount}件を仕分けしました${skipped.length > 0 ? `（実行しなかったもの: ${skipped.map((s) => `${s.fileName} ${s.reason ?? ''}`).join('、')}）` : ''}`);
      await reload();
    } catch {
      setError('仕分けの実行に失敗しました');
    }
  };

  const resetSample = async () => {
    if (!window.confirm('見本データに戻します。受け取りフォルダと保存フォルダの中身、今の規則と台帳は置き換わります。よろしいですか？')) return;
    setError('');
    try {
      await api.reset();
      setNotice('見本データに戻しました');
      await reload();
    } catch {
      setError('見本データへの復元に失敗しました');
    }
  };

  const addRule = async () => {
    const keywords = ruleKeywords.split(/[,、]/).map((k) => k.trim()).filter(Boolean);
    if (!ruleName.trim() || keywords.length === 0 || !ruleDocType.trim() || !ruleFolder.trim()) {
      setError('規則の名前、キーワード、種別、仕分け先をすべて入れてください');
      return;
    }
    setError('');
    try {
      await api.addRule({ name: ruleName.trim(), keywords, docType: ruleDocType.trim(), folderPattern: ruleFolder.trim() });
      setNotice(`規則「${ruleName.trim()}」を追加しました`);
      setRuleName('');
      setRuleKeywords('');
      setRuleDocType('');
      await reload();
    } catch {
      setError('規則の追加に失敗しました');
    }
  };

  const deleteRule = async (rule: FilingRule) => {
    if (!window.confirm(`規則「${rule.name}」を削除します。よろしいですか？`)) return;
    setError('');
    try {
      await api.deleteRule(rule.id);
      setNotice(`規則「${rule.name}」を削除しました`);
      await reload();
    } catch {
      setError('規則の削除に失敗しました');
    }
  };

  if (loading) return <div className="p-8 text-gray-600">読み込み中…</div>;

  if (tokenRequired) return (
    <div className="mx-auto max-w-xl p-8">
      <h1 className="mb-2 text-xl font-bold">書類の仕分け・台帳</h1>
      <p className="mb-4 text-sm text-gray-600">サーバー起動時のログに表示された「ログイン用トークン」を、下に入力してください。</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setToken(tokenInput.trim()); setLoading(true); void reload(); }}>
        <input className="flex-1 rounded border px-3 py-2" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} placeholder="トークン" />
        <button className="rounded bg-blue-600 px-4 py-2 text-white" type="submit">開く</button>
      </form>
      {getToken() && <p className="mt-2 text-xs text-gray-500">入力済みのトークンで読み込めませんでした。</p>}
    </div>
  );

  const readyCount = plan.filter((item) => item.status === 'ready').length;
  const reviewCount = plan.length - readyCount;

  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">書類の仕分け・台帳</h1>
          <p className="mt-1 text-sm text-gray-600">
            受け取りフォルダ（server/data/inbox）に入った書類を、規則に従って名前を付け直し、フォルダへ仕分けして台帳に残します。
            実行する前に、必ず下のプレビューで確認してください。
          </p>
        </div>
        <button className="rounded border px-3 py-1.5 text-sm" onClick={() => void resetSample()}>見本データに戻す</button>
      </header>

      {notice && <div className="mb-4 rounded bg-green-50 px-4 py-2 text-sm text-green-800">{notice}</div>}
      {error && <div className="mb-4 rounded bg-red-50 px-4 py-2 text-sm text-red-800">{error}</div>}
      {(data?.recoveryNotices ?? []).length > 0 && (
        <div className="mb-4 rounded bg-amber-50 px-4 py-2 text-sm text-amber-800">
          <p className="font-medium">前回の仕分けが途中で止まっていたため、起動時に復旧しました。次のファイルは要確認です。</p>
          <ul className="mt-1 list-disc pl-5">
            {(data?.recoveryNotices ?? []).map((n) => (
              <li key={n.fileName}>{n.fileName}: {n.message}</li>
            ))}
          </ul>
        </div>
      )}

      <section className="mb-8">
        <h2 className="mb-2 text-lg font-semibold">仕分けのプレビュー（受け取りフォルダ: {plan.length}件、実行できます: {readyCount}件、要確認: {reviewCount}件）</h2>
        {plan.length === 0 ? (
          <p className="text-sm text-gray-600">受け取りフォルダにファイルがありません。書類ファイルを server/data/inbox に置いてから、画面を再読み込みしてください。</p>
        ) : (
          <>
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-gray-50 text-left">
                  <th className="px-2 py-2">実行</th>
                  <th className="px-2 py-2">元の名前</th>
                  <th className="px-2 py-2">新しい名前</th>
                  <th className="px-2 py-2">仕分け先</th>
                  <th className="px-2 py-2">状態</th>
                </tr>
              </thead>
              <tbody>
                {plan.map((item) => (
                  <tr key={item.fileName} className="border-b">
                    <td className="px-2 py-2">
                      <input type="checkbox" disabled={item.status !== 'ready'} checked={selected.has(item.fileName)} onChange={() => toggle(item.fileName)} />
                    </td>
                    <td className="px-2 py-2">{item.fileName}</td>
                    <td className="px-2 py-2">{item.newName ?? '―'}</td>
                    <td className="px-2 py-2">{item.destinationFolder ?? '―'}</td>
                    <td className="px-2 py-2"><StatusBadge status={item.status} />{item.reason && <span className="ml-2 text-xs text-gray-600">{item.reason}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="mt-3 rounded bg-blue-600 px-4 py-2 text-white disabled:bg-gray-300" disabled={selected.size === 0} onClick={() => void execute()}>
              確認して実行する（{selected.size}件）
            </button>
            <p className="mt-2 text-xs text-gray-500">要確認のファイルは実行されず、受け取りフォルダに残ります。同名のファイルがある場合は上書きしません。</p>
          </>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-2 text-lg font-semibold">仕分け規則</h2>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b bg-gray-50 text-left">
              <th className="px-2 py-2">名前</th>
              <th className="px-2 py-2">キーワード（ファイル名に含む）</th>
              <th className="px-2 py-2">種別</th>
              <th className="px-2 py-2">仕分け先のパターン</th>
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {(data?.rules ?? []).map((rule) => (
              <tr key={rule.id} className="border-b">
                <td className="px-2 py-2">{rule.name}</td>
                <td className="px-2 py-2">{rule.keywords.join('、')}</td>
                <td className="px-2 py-2">{rule.docType}</td>
                <td className="px-2 py-2">{rule.folderPattern}</td>
                <td className="px-2 py-2"><button className="text-red-600" onClick={() => void deleteRule(rule)}>削除</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 flex flex-wrap gap-2">
          <input className="rounded border px-2 py-1.5" placeholder="規則の名前（例: 請求書）" value={ruleName} onChange={(e) => setRuleName(e.target.value)} />
          <input className="rounded border px-2 py-1.5" placeholder="キーワード（例: 請求書、請求）" value={ruleKeywords} onChange={(e) => setRuleKeywords(e.target.value)} />
          <input className="rounded border px-2 py-1.5" placeholder="種別（例: 請求書）" value={ruleDocType} onChange={(e) => setRuleDocType(e.target.value)} />
          <input className="rounded border px-2 py-1.5" placeholder="仕分け先（例: {'{年月}'}/{'{種別}'}）" value={ruleFolder} onChange={(e) => setRuleFolder(e.target.value)} />
          <button className="rounded bg-gray-800 px-3 py-1.5 text-white" onClick={() => void addRule()}>規則を追加</button>
        </div>
        <p className="mt-2 text-xs text-gray-500">規則は上から順に試し、最初に当たった規則を使います。仕分け先には {'{年}'}、{'{年月}'}、{'{種別}'}、{'{取引先}'} が使えます。</p>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">台帳（{data?.ledger.length ?? 0}件）</h2>
        {(data?.ledger.length ?? 0) === 0 ? (
          <p className="text-sm text-gray-600">まだ仕分けを実行していません。</p>
        ) : (
          <>
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-gray-50 text-left">
                  <th className="px-2 py-2">元の名前</th>
                  <th className="px-2 py-2">新しい名前</th>
                  <th className="px-2 py-2">仕分け先</th>
                  <th className="px-2 py-2">日時</th>
                </tr>
              </thead>
              <tbody>
                {(data?.ledger ?? []).map((entry) => (
                  <tr key={entry.id} className="border-b">
                    <td className="px-2 py-2">{entry.originalName}</td>
                    <td className="px-2 py-2">{entry.newName}</td>
                    <td className="px-2 py-2">{entry.destination}</td>
                    <td className="px-2 py-2">{new Date(entry.executedAt).toLocaleString('ja-JP')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="mt-3 inline-block rounded border px-3 py-1.5 text-sm" onClick={() => { void api.downloadLedgerCsv(); }}>台帳をCSVで出す</button>
          </>
        )}
      </section>
    </div>
  );
}
