import { useEffect, useState } from 'react';
import { api, ApiError, type ConvertResult, type Rule, type SampleSummary } from '../lib/api.js';

interface Props {
  rules: Rule[];
}

export function ConvertPanel({ rules }: Props) {
  const [ruleId, setRuleId] = useState('');
  const [csvText, setCsvText] = useState('');
  const [samples, setSamples] = useState<SampleSummary[]>([]);
  const [result, setResult] = useState<ConvertResult | null>(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (rules.length > 0 && ruleId === '') setRuleId(rules[0].id);
  }, [rules, ruleId]);

  useEffect(() => {
    api.listSamples().then(setSamples).catch(() => setSamples([]));
  }, []);

  const loadSample = async (id: string): Promise<void> => {
    if (!id) return;
    try {
      const sample = await api.getSample(id);
      setCsvText(sample.csvText);
      setResult(null);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '見本を読めませんでした');
    }
  };

  const onFile = (file: File | undefined): void => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(typeof reader.result === 'string' ? reader.result : '');
      setResult(null);
      setError('');
    };
    reader.readAsText(file, 'UTF-8');
  };

  const run = async (): Promise<void> => {
    setError('');
    setResult(null);
    if (!ruleId) { setError('ルールを選んでください'); return; }
    if (csvText.trim() === '') { setError('変換するCSVを入れてください'); return; }
    setRunning(true);
    try {
      setResult(await api.convert(ruleId, csvText));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '変換できませんでした');
    } finally {
      setRunning(false);
    }
  };

  const download = (): void => {
    if (!result) return;
    const blob = new Blob([result.csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '変換結果.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectCls = 'rounded border border-slate-300 px-2 py-1 text-sm';

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="mb-3 text-base font-semibold">変換する</h2>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          ルール:
          <select className={selectCls} value={ruleId} onChange={(e) => setRuleId(e.target.value)}>
            {rules.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          見本を入れる:
          <select className={selectCls} defaultValue="" onChange={(e) => void loadSample(e.target.value)}>
            <option value="">選んでください</option>
            {samples.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          CSVファイル:
          <input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
      </div>

      <textarea
        className="h-44 w-full rounded border border-slate-300 p-2 font-mono text-xs"
        value={csvText}
        onChange={(e) => setCsvText(e.target.value)}
        placeholder="ここにCSVを貼り付けるか、上の見本・ファイルから入れてください"
      />

      <div className="mt-3">
        <button type="button" disabled={running} className="rounded bg-slate-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" onClick={() => void run()}>
          {running ? '変換中…' : '変換する'}
        </button>
      </div>

      {error && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {result && (
        <div className="mt-4">
          <div className="mb-3 flex flex-wrap gap-3">
            <div className="rounded bg-slate-100 px-4 py-2 text-center">
              <div className="text-xs text-slate-500">入力</div>
              <div className="text-lg font-bold">{result.totalRows}件</div>
            </div>
            <div className="rounded bg-emerald-50 px-4 py-2 text-center">
              <div className="text-xs text-slate-500">変換できた</div>
              <div className="text-lg font-bold text-emerald-700">{result.convertedRows}件</div>
            </div>
            <div className="rounded bg-amber-50 px-4 py-2 text-center">
              <div className="text-xs text-slate-500">要確認</div>
              <div className="text-lg font-bold text-amber-700">{result.issueRows}件</div>
            </div>
            <button type="button" className="ml-auto rounded bg-emerald-700 px-4 py-2 text-sm font-medium text-white" onClick={download}>
              変換結果CSVをダウンロード
            </button>
          </div>

          {result.issues.length > 0 && (
            <div className="mb-3">
              <h3 className="mb-1 text-sm font-semibold text-amber-800">要確認（変換から外した行）</h3>
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-amber-50 text-left">
                    <th className="border border-slate-200 px-2 py-1 w-24">行番号</th>
                    <th className="border border-slate-200 px-2 py-1">理由</th>
                  </tr>
                </thead>
                <tbody>
                  {result.issues.map((issue) => (
                    <tr key={issue.rowNumber}>
                      <td className="border border-slate-200 px-2 py-1">{issue.rowNumber}行目</td>
                      <td className="border border-slate-200 px-2 py-1">{issue.reasons.join(' / ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="mb-1 text-sm font-semibold">変換結果（先頭100件まで表示）</h3>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-slate-100 text-left">
                  {result.headers.map((h) => <th key={h} className="border border-slate-200 px-2 py-1">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {result.rows.slice(0, 100).map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => <td key={j} className="border border-slate-200 px-2 py-1">{cell}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
