import { useCallback, useEffect, useState } from 'react';
import {
  api, ApiError, getToken, setToken, yen,
  type DocumentSummary, type LedgerDocument, type ParsedLine, type Settings,
} from './lib/api.js';

const inputClass = 'border border-gray-300 rounded px-2 py-1 text-sm w-full';
const buttonClass = 'bg-blue-600 text-white rounded px-3 py-1.5 text-sm hover:bg-blue-700 disabled:opacity-50';
const subButtonClass = 'border border-gray-300 rounded px-3 py-1.5 text-sm hover:bg-gray-50';

function TokenGate({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState('');
  return (
    <div className="max-w-md mx-auto mt-16 bg-white rounded shadow p-6">
      <h1 className="text-lg font-bold mb-2">PDF明細の転記・仕訳化</h1>
      <p className="text-sm text-gray-600 mb-4">
        この道具はローカル専用で、アプリトークンが必要です。サーバー起動時のログに表示された
        「ログイン用トークン」を貼り付けてください。
      </p>
      <input className={inputClass} value={value} onChange={(e) => setValue(e.target.value)} placeholder="アプリトークン" />
      <button
        className={`${buttonClass} mt-3`}
        onClick={() => { setToken(value.trim()); onDone(); }}
      >
        開く
      </button>
    </div>
  );
}

interface LineDraft {
  date: string;
  description: string;
  withdrawal: string;
  deposit: string;
  account: string;
}

function toDraft(line: ParsedLine): LineDraft {
  return {
    date: line.date ?? '',
    description: line.description,
    withdrawal: line.withdrawal === null ? '' : String(line.withdrawal),
    deposit: line.deposit === null ? '' : String(line.deposit),
    account: line.account ?? '',
  };
}

function LineRow({ doc, line, onUpdated }: { doc: LedgerDocument; line: ParsedLine; onUpdated: (doc: LedgerDocument) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<LineDraft>(() => toDraft(line));
  const [error, setError] = useState('');

  const save = async () => {
    setError('');
    const amount = (v: string) => (v.trim() === '' ? null : Number(v.replace(/[,\s]/g, '')));
    const body = {
      date: draft.date.trim() === '' ? null : draft.date.trim(),
      description: draft.description,
      withdrawal: amount(draft.withdrawal),
      deposit: amount(draft.deposit),
      account: draft.account.trim() === '' ? null : draft.account.trim(),
    };
    if ((body.withdrawal !== null && Number.isNaN(body.withdrawal)) || (body.deposit !== null && Number.isNaN(body.deposit))) {
      setError('金額は数字で入れてください');
      return;
    }
    try {
      const updated = await api.updateLine(doc.id, line.id, body);
      onUpdated(updated);
      setEditing(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '保存できませんでした');
    }
  };

  if (!editing) {
    return (
      <tr className={line.needsCheck ? 'bg-amber-50' : ''}>
        <td className="px-2 py-1.5 whitespace-nowrap">{line.date ?? '―'}</td>
        <td className="px-2 py-1.5">{line.description || line.rawText}</td>
        <td className="px-2 py-1.5 text-right whitespace-nowrap">{yen(line.withdrawal)}</td>
        <td className="px-2 py-1.5 text-right whitespace-nowrap">{yen(line.deposit)}</td>
        <td className="px-2 py-1.5">
          {line.account ?? '―'}
          {line.matchedKeyword && <span className="text-xs text-gray-500 ml-1">（{line.matchedKeyword}）</span>}
        </td>
        <td className="px-2 py-1.5">
          {line.needsCheck
            ? <span className="text-amber-700 text-xs font-bold">要確認: {line.checkReasons.join('、')}</span>
            : <span className="text-green-700 text-xs">OK</span>}
        </td>
        <td className="px-2 py-1.5">
          <button className="text-blue-600 text-sm underline" onClick={() => { setDraft(toDraft(line)); setEditing(true); }}>直す</button>
        </td>
      </tr>
    );
  }

  return (
    <tr className="bg-blue-50">
      <td className="px-2 py-1.5"><input className={inputClass} value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} placeholder="2026-11-02" /></td>
      <td className="px-2 py-1.5"><input className={inputClass} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></td>
      <td className="px-2 py-1.5"><input className={inputClass} value={draft.withdrawal} onChange={(e) => setDraft({ ...draft, withdrawal: e.target.value })} placeholder="出金" /></td>
      <td className="px-2 py-1.5"><input className={inputClass} value={draft.deposit} onChange={(e) => setDraft({ ...draft, deposit: e.target.value })} placeholder="入金" /></td>
      <td className="px-2 py-1.5"><input className={inputClass} value={draft.account} onChange={(e) => setDraft({ ...draft, account: e.target.value })} placeholder="勘定科目" /></td>
      <td className="px-2 py-1.5 text-xs text-gray-600">原文: {line.rawText}{error && <div className="text-red-600">{error}</div>}</td>
      <td className="px-2 py-1.5 whitespace-nowrap">
        <button className="text-blue-600 text-sm underline mr-2" onClick={save}>保存</button>
        <button className="text-gray-600 text-sm underline" onClick={() => setEditing(false)}>やめる</button>
      </td>
    </tr>
  );
}

function SettingsPanel({ settings, onSaved }: { settings: Settings; onSaved: (s: Settings) => void }) {
  const [draft, setDraft] = useState<Settings>(settings);
  const [message, setMessage] = useState('');
  useEffect(() => { setDraft(settings); }, [settings]);

  const save = async () => {
    setMessage('');
    try {
      const cleaned: Settings = {
        bankAccountName: draft.bankAccountName,
        accountRules: draft.accountRules.filter((r) => r.keyword.trim() && r.account.trim()),
        formats: draft.formats.filter((f) => f.name.trim()),
      };
      const saved = await api.updateSettings(cleaned);
      onSaved(saved);
      setMessage('設定を保存しました。新しい設定は、次に取り込むPDFから効きます。');
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : '設定を保存できませんでした');
    }
  };

  return (
    <div className="bg-white rounded shadow p-4 mt-6">
      <h2 className="font-bold mb-2">設定（変える所はここだけ）</h2>
      <label className="block text-sm mb-3">
        銀行口座の科目名
        <input className={inputClass} value={draft.bankAccountName}
          onChange={(e) => setDraft({ ...draft, bankAccountName: e.target.value })} />
      </label>

      <h3 className="font-bold text-sm mt-4 mb-1">勘定科目のキーワード（上から順に当たりを探します）</h3>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-gray-500"><th className="py-1">キーワード</th><th>勘定科目</th><th>向き</th><th /></tr></thead>
        <tbody>
          {draft.accountRules.map((rule, i) => (
            <tr key={i}>
              <td className="py-0.5 pr-1"><input className={inputClass} value={rule.keyword} onChange={(e) => {
                const next = [...draft.accountRules]; next[i] = { ...rule, keyword: e.target.value }; setDraft({ ...draft, accountRules: next });
              }} /></td>
              <td className="py-0.5 pr-1"><input className={inputClass} value={rule.account} onChange={(e) => {
                const next = [...draft.accountRules]; next[i] = { ...rule, account: e.target.value }; setDraft({ ...draft, accountRules: next });
              }} /></td>
              <td className="py-0.5 pr-1">
                <select className={inputClass} value={rule.side} onChange={(e) => {
                  const next = [...draft.accountRules]; next[i] = { ...rule, side: e.target.value as Settings['accountRules'][number]['side'] }; setDraft({ ...draft, accountRules: next });
                }}>
                  <option value="withdrawal">出金</option>
                  <option value="deposit">入金</option>
                  <option value="both">両方</option>
                </select>
              </td>
              <td><button className="text-red-600 text-sm" onClick={() => setDraft({ ...draft, accountRules: draft.accountRules.filter((_, j) => j !== i) })}>削除</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className={`${subButtonClass} mt-1`} onClick={() => setDraft({ ...draft, accountRules: [...draft.accountRules, { keyword: '', account: '', side: 'withdrawal' }] })}>キーワードを追加</button>

      <h3 className="font-bold text-sm mt-5 mb-1">明細の書式（列の位置。新しい銀行・書式はここに足します）</h3>
      {draft.formats.map((format, i) => (
        <div key={i} className="border border-gray-200 rounded p-2 mb-2">
          <div className="flex gap-2 items-center mb-1">
            <input className={inputClass} value={format.name} onChange={(e) => {
              const next = [...draft.formats]; next[i] = { ...format, name: e.target.value }; setDraft({ ...draft, formats: next });
            }} />
            <button className="text-red-600 text-sm whitespace-nowrap" onClick={() => setDraft({ ...draft, formats: draft.formats.filter((_, j) => j !== i) })}>削除</button>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs text-gray-600">
            {(['dateMaxX', 'withdrawalMinX', 'withdrawalMaxX', 'depositMinX', 'depositMaxX', 'balanceMinX'] as const).map((key) => (
              <label key={key}>{key}
                <input className={inputClass} type="number" value={format[key]} onChange={(e) => {
                  const next = [...draft.formats]; next[i] = { ...format, [key]: Number(e.target.value) }; setDraft({ ...draft, formats: next });
                }} />
              </label>
            ))}
          </div>
        </div>
      ))}
      <button className={subButtonClass} onClick={() => setDraft({
        ...draft,
        formats: [...draft.formats, { name: '新しい書式', dateMaxX: 120, withdrawalMinX: 305, withdrawalMaxX: 398, depositMinX: 398, depositMaxX: 486, balanceMinX: 486 }],
      })}>書式を追加</button>

      <div className="mt-4">
        <button className={buttonClass} onClick={save}>設定を保存</button>
        {message && <span className="text-sm ml-3">{message}</span>}
      </div>
    </div>
  );
}

export function App() {
  const [unauthorized, setUnauthorized] = useState(false);
  const [summaries, setSummaries] = useState<DocumentSummary[]>([]);
  const [selected, setSelected] = useState<LedgerDocument | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, s] = await Promise.all([api.list(), api.getSettings()]);
      setSummaries(list);
      setSettings(s);
      setUnauthorized(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setUnauthorized(true);
      else setError(err instanceof ApiError ? err.message : '読み込めませんでした');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const open = async (id: string) => {
    try {
      setSelected(await api.get(id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '開けませんでした');
    }
  };

  const upload = async (file: File) => {
    setBusy(true);
    setError('');
    try {
      const doc = await api.upload(file);
      await load();
      setSelected(doc);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '取り込めませんでした');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm('このPDFの読み取り結果と、保存したPDFファイルを削除します。よろしいですか。')) return;
    await api.remove(id);
    if (selected?.id === id) setSelected(null);
    await load();
  };

  if (unauthorized && !getToken()) return <div className="min-h-screen bg-gray-100"><TokenGate onDone={load} /></div>;
  if (unauthorized) return (
    <div className="min-h-screen bg-gray-100"><TokenGate onDone={load} /></div>
  );

  const needsCheck = selected?.lines.filter((l) => l.needsCheck).length ?? 0;

  return (
    <div className="min-h-screen bg-gray-100 text-gray-900">
      <div className="max-w-6xl mx-auto p-4">
        <h1 className="text-xl font-bold mb-1">PDF明細の転記・仕訳化</h1>
        <p className="text-sm text-gray-600 mb-4">
          銀行明細や請求書のPDF（テキストを取り出せる形式）を読み取り、日付・摘要・金額の表にして、仕訳CSVを出します。
          読み取れなかった行は推測で埋めず「要確認」で出します。
        </p>

        {error && <div className="bg-red-50 border border-red-300 text-red-700 rounded p-3 mb-4 text-sm">{error}</div>}

        <div className="bg-white rounded shadow p-4 mb-4">
          <h2 className="font-bold mb-2">PDFを取り込む</h2>
          <p className="text-sm text-gray-600 mb-2">見本はこの製品の samples フォルダにある sample-statement.pdf（架空の銀行明細）です。</p>
          <input
            type="file" accept="application/pdf,.pdf" disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }}
          />
          {busy && <span className="text-sm ml-2">読み取り中…</span>}
        </div>

        <div className="bg-white rounded shadow p-4 mb-4">
          <h2 className="font-bold mb-2">取り込んだPDF</h2>
          {summaries.length === 0 && <p className="text-sm text-gray-500">まだありません。</p>}
          <ul>
            {summaries.map((doc) => (
              <li key={doc.id} className="flex items-center gap-3 py-1.5 border-b border-gray-100 text-sm">
                <button className="text-blue-600 underline" onClick={() => void open(doc.id)}>{doc.fileName}</button>
                <span className="text-gray-500">{doc.pageCount}ページ</span>
                {doc.status === 'no-text'
                  ? <span className="text-red-600 font-bold">テキストが取り出せませんでした</span>
                  : <span>{doc.lineCount}行 / 要確認 {doc.needsCheckCount}件</span>}
                <button className="text-red-600 ml-auto" onClick={() => void remove(doc.id)}>削除</button>
              </li>
            ))}
          </ul>
        </div>

        {selected && (
          <div className="bg-white rounded shadow p-4">
            <h2 className="font-bold mb-1">{selected.fileName}</h2>
            {selected.status === 'no-text' ? (
              <p className="text-sm text-red-600">
                このPDFからはテキストが取り出せませんでした。スキャン画像のPDFは対象外です（文字の読み取りはしません）。
                テキストを取り出せる形式のPDFで試してください。
              </p>
            ) : (
              <>
                <p className="text-sm text-gray-600 mb-2">
                  書式: {selected.formatName ?? '―'} / 全{selected.lines.length}行 / 要確認 {needsCheck}件。
                  仕訳CSVには要確認の行は入りません。先に「直す」で確かめてください。
                </p>
                <button type="button" className={`${buttonClass} inline-block mb-3`} onClick={() => { void api.downloadJournalCsv(selected.id); }}>仕訳CSVをダウンロード</button>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="text-left text-gray-500 border-b">
                        <th className="px-2 py-1">日付</th><th className="px-2 py-1">摘要</th>
                        <th className="px-2 py-1 text-right">出金</th><th className="px-2 py-1 text-right">入金</th>
                        <th className="px-2 py-1">勘定科目（候補）</th><th className="px-2 py-1">状態</th><th />
                      </tr>
                    </thead>
                    <tbody>
                      {selected.lines.map((line) => (
                        <LineRow key={line.id} doc={selected} line={line} onUpdated={(doc) => { setSelected(doc); void load(); }} />
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {settings && <SettingsPanel settings={settings} onSaved={setSettings} />}
      </div>
    </div>
  );
}
