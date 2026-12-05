import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError, api, setToken,
  type PlanResult, type Recipient, type StoreData,
} from './lib/api.js';

function fieldsToText(fields: Record<string, string>): string {
  return Object.entries(fields).map(([k, v]) => `${k}=${v}`).join('\n');
}

function textToFields(text: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (key) fields[key] = line.slice(eq + 1).trim();
  }
  return fields;
}

export function App() {
  const [data, setData] = useState<StoreData | null>(null);
  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [tokenRequired, setTokenRequired] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // 宛先の追加・編集フォーム
  const [editId, setEditId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formDestination, setFormDestination] = useState('');
  const [formFileName, setFormFileName] = useState('');
  const [formFields, setFormFields] = useState('');

  // ファイル一覧とひな形の編集
  const [filesText, setFilesText] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  const recipientFileRef = useRef<HTMLInputElement>(null);
  const fileListRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    try {
      const d = await api.getData();
      setData(d);
      setFilesText(d.files.join('\n'));
      setSubject(d.template.subject);
      setBody(d.template.body);
      setTokenRequired(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setTokenRequired(true);
      else setError('読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const refreshPlan = useCallback(async () => {
    try {
      setPlan(await api.plan());
    } catch {
      setError('検査に失敗しました');
    }
  }, []);

  const importFile = async (kind: 'recipients' | 'files', file: File) => {
    const label = kind === 'recipients' ? '宛先一覧' : 'ファイル一覧';
    if (!window.confirm(`今の${label}を、選んだCSVの内容に置き換えます。よろしいですか？`)) return;
    setError('');
    try {
      const text = await file.text();
      const res = kind === 'recipients' ? await api.importRecipients(text) : await api.importFiles(text);
      const skippedNote = res.skipped.length > 0
        ? `（読み込めなかった行: ${res.skipped.map((s) => `${s.row}行目 ${s.reason}`).join('、')}）`
        : '';
      setNotice(`${label}を${res.imported}件読み込みました${skippedNote}`);
      setPlan(null);
      await reload();
    } catch {
      setError(`${label}の読み込みに失敗しました`);
    }
  };

  const resetSample = async () => {
    if (!window.confirm('見本データに戻します。今のデータはバックアップとして残ってから置き換わります。よろしいですか？')) return;
    setError('');
    try {
      await api.reset();
      setPlan(null);
      setEditId(null);
      setNotice('見本データに戻しました');
      await reload();
    } catch {
      setError('見本データへの復元に失敗しました');
    }
  };

  const startEdit = (r: Recipient) => {
    setEditId(r.id);
    setFormName(r.name);
    setFormDestination(r.destination);
    setFormFileName(r.fileName);
    setFormFields(fieldsToText(r.fields));
  };

  const clearForm = () => {
    setEditId(null);
    setFormName('');
    setFormDestination('');
    setFormFileName('');
    setFormFields('');
  };

  const submitRecipient = async () => {
    if (!formName.trim()) { setError('名前を入力してください'); return; }
    setError('');
    const input = {
      name: formName.trim(),
      destination: formDestination.trim(),
      fileName: formFileName.trim(),
      fields: textToFields(formFields),
    };
    try {
      if (editId) await api.updateRecipient(editId, input);
      else await api.addRecipient(input);
      setNotice(editId ? '宛先を更新しました（確認はやり直しになります）' : '宛先を追加しました');
      clearForm();
      setPlan(null);
      await reload();
    } catch {
      setError('宛先の保存に失敗しました');
    }
  };

  const saveFiles = async () => {
    setError('');
    try {
      const files = filesText.split('\n').map((s) => s.trim()).filter(Boolean);
      await api.setFiles(files);
      setNotice('ファイル一覧を保存しました（確認はやり直しになります）');
      setPlan(null);
      await reload();
    } catch {
      setError('ファイル一覧の保存に失敗しました');
    }
  };

  const saveTemplate = async () => {
    setError('');
    try {
      await api.setTemplate({ subject, body });
      setNotice('文面のひな形を保存しました（確認はやり直しになります）');
      setPlan(null);
      await reload();
    } catch {
      setError('文面のひな形の保存に失敗しました');
    }
  };

  const toggleConfirm = async (id: string, confirmed: boolean) => {
    setError('');
    try {
      await api.confirm(id, confirmed);
      await reload();
      await refreshPlan();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '確認の更新に失敗しました');
    }
  };

  const fieldKeys = useMemo(
    () => [...new Set((data?.recipients ?? []).flatMap((r) => Object.keys(r.fields)))],
    [data],
  );
  const planById = useMemo(
    () => new Map((plan?.rows ?? []).map((row) => [row.recipientId, row])),
    [plan],
  );

  if (loading) return <div className="p-8 text-gray-600">読み込み中…</div>;

  if (tokenRequired) return (
    <div className="mx-auto max-w-xl p-8">
      <h1 className="mb-2 text-xl font-bold">個別一括送信の準備</h1>
      <p className="mb-4 text-sm text-gray-600">サーバー起動時にコンソールへ表示された「ログイン用トークン」を下に入力してください。</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setToken(tokenInput.trim()); setLoading(true); void reload(); }}>
        <input className="w-96 rounded border px-2 py-1" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} placeholder="トークン" />
        <button className="rounded bg-blue-600 px-4 py-1 text-white" type="submit">開く</button>
      </form>
    </div>
  );

  const summary = plan?.summary;

  return (
    <div className="mx-auto max-w-5xl p-6">
      <h1 className="text-2xl font-bold">個別一括送信の準備</h1>
      <p className="mt-1 text-sm text-gray-600">
        宛先ごとに違うファイルを送る作業の「準備」をする道具です。対応表を作り、文面の下書きを差し込み、
        おかしい所を「要確認」として出します。実際の送信はこの道具では行いません。
      </p>

      {notice && <div className="mt-4 rounded bg-blue-50 px-4 py-2 text-sm text-blue-800">{notice}</div>}
      {error && <div className="mt-4 rounded bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}

      <section className="mt-6 rounded border p-4">
        <h2 className="font-bold">1. 宛先とファイルの用意</h2>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <span>宛先一覧CSV（{data?.recipients.length ?? 0}件）</span>
          <button className="rounded border px-3 py-1" onClick={() => recipientFileRef.current?.click()}>CSVを選ぶ</button>
          <input ref={recipientFileRef} type="file" accept=".csv,text/csv" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile('recipients', f); e.target.value = ''; }} />
          <span>ファイル一覧CSV（{data?.files.length ?? 0}件）</span>
          <button className="rounded border px-3 py-1" onClick={() => fileListRef.current?.click()}>CSVを選ぶ</button>
          <input ref={fileListRef} type="file" accept=".csv,text/csv" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile('files', f); e.target.value = ''; }} />
          <button className="rounded border px-3 py-1" onClick={() => void resetSample()}>見本データに戻す</button>
        </div>

        <table className="mt-4 w-full text-sm">
          <thead><tr className="text-left text-gray-500"><th className="py-1">名前</th><th>送り先</th><th>ファイル名</th><th>差し込み項目</th><th>確認</th><th></th></tr></thead>
          <tbody>
            {(data?.recipients ?? []).map((r) => (
              <tr key={r.id} className="border-t">
                <td className="py-1">{r.name}</td>
                <td>{r.destination || <span className="text-red-600">（空）</span>}</td>
                <td>{r.fileName || <span className="text-red-600">（未割当）</span>}</td>
                <td className="text-gray-600">{Object.entries(r.fields).map(([k, v]) => `${k}: ${v || '（空）'}`).join('、')}</td>
                <td>{r.confirmed ? '確認済み' : '未確認'}</td>
                <td className="whitespace-nowrap">
                  <button className="mr-2 text-blue-600 underline" onClick={() => startEdit(r)}>編集</button>
                  <button className="text-red-600 underline" onClick={() => {
                    if (!window.confirm(`${r.name} を削除します。よろしいですか？`)) return;
                    void api.deleteRecipient(r.id).then(() => { setPlan(null); return reload(); });
                  }}>削除</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-4 rounded bg-gray-50 p-3">
          <h3 className="text-sm font-bold">{editId ? '宛先を編集' : '宛先を追加'}</h3>
          <div className="mt-2 grid gap-2 text-sm md:grid-cols-2">
            <label>名前<input className="mt-1 w-full rounded border px-2 py-1" value={formName} onChange={(e) => setFormName(e.target.value)} /></label>
            <label>送り先<input className="mt-1 w-full rounded border px-2 py-1" value={formDestination} onChange={(e) => setFormDestination(e.target.value)} placeholder="例: aoki@example.com" /></label>
            <label>ファイル名
              <input className="mt-1 w-full rounded border px-2 py-1" value={formFileName} onChange={(e) => setFormFileName(e.target.value)} list="file-options" />
              <datalist id="file-options">{(data?.files ?? []).map((f) => <option key={f} value={f} />)}</datalist>
            </label>
            <label>差し込み項目（1行に1つ「項目名=値」）
              <textarea className="mt-1 w-full rounded border px-2 py-1" rows={3} value={formFields} onChange={(e) => setFormFields(e.target.value)} placeholder={'対象月=2026年11月分\n金額=52,000円'} />
            </label>
          </div>
          <div className="mt-2 flex gap-2">
            <button className="rounded bg-blue-600 px-4 py-1 text-white" onClick={() => void submitRecipient()}>{editId ? '更新する' : '追加する'}</button>
            {editId && <button className="rounded border px-3 py-1" onClick={clearForm}>やめる</button>}
          </div>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <h3 className="text-sm font-bold">送るファイルの一覧（1行に1つ）</h3>
            <textarea className="mt-1 w-full rounded border px-2 py-1 text-sm" rows={6} value={filesText} onChange={(e) => setFilesText(e.target.value)} />
            <button className="mt-1 rounded border px-3 py-1 text-sm" onClick={() => void saveFiles()}>ファイル一覧を保存</button>
          </div>
          <div>
            <h3 className="text-sm font-bold">文面のひな形</h3>
            <input className="mt-1 w-full rounded border px-2 py-1 text-sm" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="件名" />
            <textarea className="mt-1 w-full rounded border px-2 py-1 text-sm" rows={6} value={body} onChange={(e) => setBody(e.target.value)} placeholder="本文" />
            <button className="mt-1 rounded border px-3 py-1 text-sm" onClick={() => void saveTemplate()}>ひな形を保存</button>
            <p className="mt-1 text-xs text-gray-500">
              差し込み: {'{{名前}}'} {'{{送り先}}'} {'{{ファイル名}}'} は宛先の情報から入ります。
              {fieldKeys.length > 0 && <>追加の項目: {fieldKeys.map((k) => `{{${k}}}`).join(' ')}</>}
            </p>
          </div>
        </div>
      </section>

      <section className="mt-6 rounded border p-4">
        <h2 className="font-bold">2. 対応表と下書きの検査</h2>
        <button className="mt-3 rounded bg-blue-600 px-5 py-2 text-white" onClick={() => void refreshPlan()}>検査する</button>
        {summary && (
          <>
            <div className="mt-4 grid grid-cols-4 gap-3 text-center">
              <div className="rounded bg-gray-100 p-3"><div className="text-sm text-gray-600">宛先</div><div className="text-lg font-bold">{summary.total}件</div></div>
              <div className="rounded bg-green-50 p-3"><div className="text-sm text-gray-600">準備OK</div><div className="text-lg font-bold">{summary.readyCount}件</div></div>
              <div className="rounded bg-amber-50 p-3"><div className="text-sm text-gray-600">要確認</div><div className="text-lg font-bold">{summary.reviewCount}件</div></div>
              <div className="rounded bg-blue-50 p-3"><div className="text-sm text-gray-600">確認済み</div><div className="text-lg font-bold">{summary.confirmedCount}件</div></div>
            </div>
            {summary.preparationComplete
              ? <div className="mt-3 rounded bg-green-100 px-4 py-2 font-bold text-green-800">準備完了: 全員分がそろい、確認も済んでいます。チェックリストを見ながら、送信はご自身で行ってください。</div>
              : <div className="mt-3 rounded bg-amber-50 px-4 py-2 text-sm text-amber-800">まだ準備は完了していません。要確認を直し、全員分を確認済みにすると「準備完了」になります。</div>}
            <div className="mt-3 text-sm">
              <button className="text-blue-600 underline" onClick={() => {
                void api.downloadChecklistCsv().catch(() => setError('チェックリストのダウンロードに失敗しました'));
              }}>送信チェックリストCSVをダウンロード</button>
            </div>

            <table className="mt-4 w-full text-sm">
              <thead><tr className="text-left text-gray-500"><th className="py-1">宛先</th><th>送り先</th><th>ファイル</th><th>状態</th><th>要確認の理由</th><th>下書き</th><th>確認</th></tr></thead>
              <tbody>
                {(data?.recipients ?? []).map((r) => {
                  const row = planById.get(r.id);
                  if (!row) return null;
                  return (
                    <tr key={r.id} className="border-t align-top">
                      <td className="py-1">{row.name}</td>
                      <td>{row.destination}</td>
                      <td>{row.fileName}</td>
                      <td>{row.ready
                        ? <span className="inline-block rounded bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">準備OK</span>
                        : <span className="inline-block rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">要確認</span>}</td>
                      <td className="text-red-700">{row.issues.join(' / ')}</td>
                      <td>
                        <details>
                          <summary className="cursor-pointer text-blue-600">見る</summary>
                          <div className="mt-1 w-72 rounded bg-gray-50 p-2">
                            <div className="font-bold">{row.subject}</div>
                            <pre className="mt-1 whitespace-pre-wrap text-xs">{row.body}</pre>
                          </div>
                        </details>
                      </td>
                      <td>
                        <input type="checkbox" checked={row.confirmed} disabled={!row.ready}
                          onChange={(e) => void toggleConfirm(r.id, e.target.checked)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </section>
    </div>
  );
}
