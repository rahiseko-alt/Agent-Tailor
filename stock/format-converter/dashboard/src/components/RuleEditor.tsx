import { useState } from 'react';
import type { ColumnRule, Rule, RuleInput, Transform } from '../lib/api.js';

type DateFormat = 'YYYY-MM-DD' | 'YYYY/MM/DD' | 'YYYYMMDD' | 'YYYY年M月D日';

interface ColState {
  targetName: string;
  mode: 'column' | 'fixed';
  sourceText: string;
  fixedValue: string;
  required: boolean;
  defaultValue: string;
  trim: boolean;
  width: 'none' | 'hankaku' | 'zenkaku';
  valueKind: 'none' | 'amount' | 'date';
  dateFormat: DateFormat;
}

function toColState(col: ColumnRule): ColState {
  const types = col.transforms.map((t) => t.type);
  const dateTransform = col.transforms.find((t) => t.type === 'date');
  return {
    targetName: col.targetName,
    mode: col.fixedValue !== null ? 'fixed' : 'column',
    sourceText: col.sourceColumns.join(', '),
    fixedValue: col.fixedValue ?? '',
    required: col.required,
    defaultValue: col.defaultValue,
    trim: types.includes('trim'),
    width: types.includes('hankaku') ? 'hankaku' : types.includes('zenkaku') ? 'zenkaku' : 'none',
    valueKind: types.includes('amount') ? 'amount' : types.includes('date') ? 'date' : 'none',
    dateFormat: dateTransform?.dateFormat ?? 'YYYY-MM-DD',
  };
}

function toColumnRule(col: ColState): ColumnRule {
  const transforms: Transform[] = [];
  if (col.trim) transforms.push({ type: 'trim' });
  if (col.width !== 'none') transforms.push({ type: col.width });
  if (col.valueKind === 'amount') transforms.push({ type: 'amount' });
  if (col.valueKind === 'date') transforms.push({ type: 'date', dateFormat: col.dateFormat });
  return {
    targetName: col.targetName.trim(),
    sourceColumns: col.mode === 'column'
      ? col.sourceText.split(/[,、]/).map((s) => s.trim()).filter((s) => s !== '')
      : [],
    fixedValue: col.mode === 'fixed' ? col.fixedValue : null,
    transforms,
    required: col.required,
    defaultValue: col.defaultValue,
  };
}

const emptyCol = (): ColState => ({
  targetName: '', mode: 'column', sourceText: '', fixedValue: '',
  required: false, defaultValue: '', trim: true, width: 'none',
  valueKind: 'none', dateFormat: 'YYYY-MM-DD',
});

interface Props {
  initial: Rule | null;
  onSave: (input: RuleInput) => Promise<void>;
  onCancel: () => void;
}

export function RuleEditor({ initial, onSave, onCancel }: Props) {
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [cols, setCols] = useState<ColState[]>(initial ? initial.columns.map(toColState) : [emptyCol()]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const update = (i: number, patch: Partial<ColState>): void => {
    setCols((prev) => prev.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  };
  const move = (i: number, delta: number): void => {
    setCols((prev) => {
      const next = [...prev];
      const target = i + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[i], next[target]] = [next[target], next[i]];
      return next;
    });
  };

  const submit = async (): Promise<void> => {
    setError('');
    if (name.trim() === '') { setError('ルール名を入れてください'); return; }
    if (cols.some((c) => c.targetName.trim() === '')) { setError('出力列名が空の列があります'); return; }
    if (cols.some((c) => c.mode === 'column' && c.sourceText.trim() === '')) {
      setError('入力列が空の列があります（固定値の列は「固定値」を選んでください）');
      return;
    }
    setSaving(true);
    try {
      await onSave({ name: name.trim(), description: description.trim(), columns: cols.map(toColumnRule) });
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存できませんでした');
      setSaving(false);
    }
  };

  const inputCls = 'w-full rounded border border-slate-300 px-2 py-1 text-sm';
  const labelCls = 'block text-xs font-medium text-slate-500';

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="mb-3 text-base font-semibold">{initial ? 'ルールを編集' : '新しいルール'}</h2>
      <div className="mb-3 grid gap-3 md:grid-cols-2">
        <div>
          <label className={labelCls}>ルール名</label>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="例: 百貨店受注→出荷システム取込" />
        </div>
        <div>
          <label className={labelCls}>説明（任意）</label>
          <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
      </div>

      <div className="space-y-3">
        {cols.map((col, i) => (
          <div key={i} className="rounded border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-700">{i + 1}列目</span>
              <button type="button" className="text-xs text-slate-500 underline" onClick={() => move(i, -1)}>↑ 上へ</button>
              <button type="button" className="text-xs text-slate-500 underline" onClick={() => move(i, 1)}>↓ 下へ</button>
              <button type="button" className="ml-auto text-xs text-red-600 underline" onClick={() => setCols((prev) => prev.filter((_, j) => j !== i))}>この列を削除</button>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <label className={labelCls}>出力列名</label>
                <input className={inputCls} value={col.targetName} onChange={(e) => update(i, { targetName: e.target.value })} placeholder="例: 注文日" />
              </div>
              <div>
                <label className={labelCls}>値の元</label>
                <select className={inputCls} value={col.mode} onChange={(e) => update(i, { mode: e.target.value as ColState['mode'] })}>
                  <option value="column">入力列から取る</option>
                  <option value="fixed">固定値を入れる</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>空欄のときの既定値（任意）</label>
                <input className={inputCls} value={col.defaultValue} onChange={(e) => update(i, { defaultValue: e.target.value })} />
              </div>
            </div>
            {col.mode === 'column' ? (
              <div className="mt-2">
                <label className={labelCls}>入力列名の候補（カンマ区切り。入力ファイルにある最初の候補を使います）</label>
                <input className={inputCls} value={col.sourceText} onChange={(e) => update(i, { sourceText: e.target.value })} placeholder="例: 受注日, 日付, 注文日" />
              </div>
            ) : (
              <div className="mt-2">
                <label className={labelCls}>固定値</label>
                <input className={inputCls} value={col.fixedValue} onChange={(e) => update(i, { fixedValue: e.target.value })} placeholder="例: 通常" />
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={col.required} onChange={(e) => update(i, { required: e.target.checked })} />
                必須（空だと要確認）
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={col.trim} onChange={(e) => update(i, { trim: e.target.checked })} />
                前後の空白を除く
              </label>
              <label className="flex items-center gap-1">
                全角・半角:
                <select className="rounded border border-slate-300 px-1 py-0.5 text-sm" value={col.width} onChange={(e) => update(i, { width: e.target.value as ColState['width'] })}>
                  <option value="none">そのまま</option>
                  <option value="hankaku">全角→半角</option>
                  <option value="zenkaku">半角→全角</option>
                </select>
              </label>
              <label className="flex items-center gap-1">
                値の整形:
                <select className="rounded border border-slate-300 px-1 py-0.5 text-sm" value={col.valueKind} onChange={(e) => update(i, { valueKind: e.target.value as ColState['valueKind'] })}>
                  <option value="none">なし</option>
                  <option value="amount">金額（カンマ・円記号を除き数字だけに）</option>
                  <option value="date">日付（形式をそろえる）</option>
                </select>
              </label>
              {col.valueKind === 'date' && (
                <label className="flex items-center gap-1">
                  日付の出力形式:
                  <select className="rounded border border-slate-300 px-1 py-0.5 text-sm" value={col.dateFormat} onChange={(e) => update(i, { dateFormat: e.target.value as DateFormat })}>
                    <option value="YYYY-MM-DD">2026-12-02</option>
                    <option value="YYYY/MM/DD">2026/12/02</option>
                    <option value="YYYYMMDD">20261202</option>
                    <option value="YYYY年M月D日">2026年12月2日</option>
                  </select>
                </label>
              )}
            </div>
          </div>
        ))}
      </div>

      <button type="button" className="mt-3 rounded border border-slate-300 px-3 py-1 text-sm" onClick={() => setCols((prev) => [...prev, emptyCol()])}>
        列を追加
      </button>

      {error && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex gap-2">
        <button type="button" disabled={saving} className="rounded bg-slate-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" onClick={() => void submit()}>
          {saving ? '保存中…' : 'ルールを保存'}
        </button>
        <button type="button" className="rounded border border-slate-300 px-4 py-2 text-sm" onClick={onCancel}>やめる</button>
      </div>
    </div>
  );
}
