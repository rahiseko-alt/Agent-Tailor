import { useState, type FC, type FormEvent } from 'react';
import type { QuoteLine } from '../lib/api.js';

export interface QuoteFormProps {
  defaultValidDays: number;
  onSubmit: (body: unknown) => Promise<void>;
}

function datePlus(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export const QuoteForm: FC<QuoteFormProps> = ({ defaultValidDays, onSubmit }) => {
  const [clientName, setClientName] = useState('');
  const [clientContact, setClientContact] = useState('');
  const [title, setTitle] = useState('');
  const [issueDate, setIssueDate] = useState(datePlus(0));
  const [validUntil, setValidUntil] = useState(datePlus(defaultValidDays));
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<QuoteLine[]>([{ description: '', quantity: 1, unitPrice: 0, taxRate: 10 }]);

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    await onSubmit({
      clientName,
      clientContact: clientContact || undefined,
      title,
      issueDate,
      validUntil: validUntil || undefined,
      note: note || undefined,
      lines: lines.filter((l) => l.description),
    });
    setClientName(''); setClientContact(''); setTitle(''); setNote('');
    setLines([{ description: '', quantity: 1, unitPrice: 0, taxRate: 10 }]);
  };

  const input = 'rounded border px-2 py-1';
  return (
    <section className="rounded-lg border bg-white p-4 shadow-sm">
      <h2 className="mb-3 font-bold">新規見積</h2>
      <form onSubmit={(e) => { void submit(e); }} className="space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-sm">取引先名<input className={`${input} w-full`} value={clientName} onChange={(e) => setClientName(e.target.value)} required /></label>
          <label className="text-sm">取引先の連絡先<input className={`${input} w-full`} value={clientContact} onChange={(e) => setClientContact(e.target.value)} placeholder="空欄だと警告が出ます" /></label>
          <label className="text-sm md:col-span-2">見積タイトル<input className={`${input} w-full`} value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="例: Webサイトリニューアル見積" /></label>
          <label className="text-sm">発行日<input className={`${input} w-full`} type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} required /></label>
          <label className="text-sm">有効期限<input className={`${input} w-full`} type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></label>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-semibold">明細</p>
          {lines.map((line, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input className={`${input} flex-1`} placeholder="品目" value={line.description}
                onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, description: e.target.value } : l)))} />
              <input className={`${input} w-20`} type="number" min={0} step="0.5" value={line.quantity}
                onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, quantity: Number(e.target.value) } : l)))} />
              <input className={`${input} w-28`} type="number" min={0} value={line.unitPrice}
                onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, unitPrice: Number(e.target.value) } : l)))} />
              <select className={input} value={line.taxRate}
                onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, taxRate: Number(e.target.value) as 10 | 8 } : l)))}>
                <option value={10}>10%</option>
                <option value={8}>8%</option>
              </select>
              <button type="button" className="text-sm text-red-600 underline"
                onClick={() => setLines(lines.filter((_, j) => j !== i))}>行を削除</button>
            </div>
          ))}
          <button type="button" className="text-sm text-blue-600 underline"
            onClick={() => setLines([...lines, { description: '', quantity: 1, unitPrice: 0, taxRate: 10 }])}>明細行を追加</button>
        </div>
        <label className="block text-sm">備考<textarea className={`${input} w-full`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></label>
        <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-white">見積を保存する</button>
      </form>
    </section>
  );
};
