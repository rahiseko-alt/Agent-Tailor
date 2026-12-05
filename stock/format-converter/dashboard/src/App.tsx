import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, getToken, setToken, type Rule, type RuleInput } from './lib/api.js';
import { ConvertPanel } from './components/ConvertPanel.js';
import { RuleEditor } from './components/RuleEditor.js';

type View = 'convert' | 'rules';

export function App() {
  const [rules, setRules] = useState<Rule[]>([]);
  const [view, setView] = useState<View>('convert');
  const [editing, setEditing] = useState<Rule | null | 'new'>(null);
  const [needsToken, setNeedsToken] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async (): Promise<void> => {
    try {
      setRules(await api.listRules());
      setNeedsToken(false);
      setLoadError('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setNeedsToken(true);
      else setLoadError('データを読み込めませんでした。サーバーが起動しているか確かめてください。');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const submitToken = (): void => {
    setToken(tokenInput.trim());
    void load();
  };

  const saveRule = async (input: RuleInput): Promise<void> => {
    if (editing && editing !== 'new') await api.updateRule(editing.id, input);
    else await api.createRule(input);
    setEditing(null);
    await load();
  };

  const deleteRule = async (rule: Rule): Promise<void> => {
    if (!window.confirm(`ルール「${rule.name}」を削除します。よろしいですか？`)) return;
    await api.deleteRule(rule.id);
    await load();
  };

  if (needsToken) {
    return (
      <div className="mx-auto max-w-md p-8">
        <h1 className="mb-2 text-xl font-bold">形式変換</h1>
        <p className="mb-4 text-sm text-slate-600">
          この道具はアプリトークンが必要です。サーバー起動時にコンソールへ表示された「ログイン用トークン」を、
          下に貼り付けてください（トークンはサーバーの server/data/.token にも保存されています）。
        </p>
        <div className="flex gap-2">
          <input
            className="w-full rounded border border-slate-300 px-2 py-1 text-sm"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="アプリトークン"
          />
          <button type="button" className="rounded bg-slate-800 px-4 py-2 text-sm font-medium text-white" onClick={submitToken}>
            開く
          </button>
        </div>
        {getToken() !== '' && <p className="mt-2 text-xs text-slate-500">保存済みのトークンで開けませんでした。新しいトークンを入れてください。</p>}
      </div>
    );
  }

  const tabCls = (active: boolean): string =>
    `rounded px-4 py-2 text-sm font-medium ${active ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-700'}`;

  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-4">
        <h1 className="text-2xl font-bold">形式変換</h1>
        <p className="text-sm text-slate-600">
          ExcelやCSVを、別のシステムに取り込む形式へ変換します。変換ルールを保存しておけば、次回からはルールを選んでファイルを入れるだけです。
        </p>
      </header>

      {loadError && <p className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{loadError}</p>}

      <nav className="mb-4 flex gap-2">
        <button type="button" className={tabCls(view === 'convert')} onClick={() => setView('convert')}>変換する</button>
        <button type="button" className={tabCls(view === 'rules')} onClick={() => setView('rules')}>変換ルール</button>
      </nav>

      {view === 'convert' && <ConvertPanel rules={rules} />}

      {view === 'rules' && (
        <div className="space-y-4">
          {editing === null ? (
            <>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-base font-semibold">保存済みのルール（{rules.length}件）</h2>
                  <button type="button" className="rounded bg-slate-800 px-3 py-1.5 text-sm font-medium text-white" onClick={() => setEditing('new')}>
                    新しいルールを作る
                  </button>
                </div>
                {rules.length === 0 && <p className="text-sm text-slate-500">ルールがまだありません。</p>}
                <ul className="divide-y divide-slate-100">
                  {rules.map((rule) => (
                    <li key={rule.id} className="flex items-start gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{rule.name}</div>
                        {rule.description && <div className="text-sm text-slate-500">{rule.description}</div>}
                        <div className="mt-1 text-xs text-slate-500">
                          出力列: {rule.columns.map((c) => c.targetName).join('、')}
                        </div>
                      </div>
                      <button type="button" className="rounded border border-slate-300 px-3 py-1 text-sm" onClick={() => setEditing(rule)}>編集</button>
                      <button type="button" className="rounded border border-red-200 px-3 py-1 text-sm text-red-600" onClick={() => void deleteRule(rule)}>削除</button>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <RuleEditor
              initial={editing === 'new' ? null : editing}
              onSave={saveRule}
              onCancel={() => setEditing(null)}
            />
          )}
        </div>
      )}
    </div>
  );
}
