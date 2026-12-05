import { useState, type FC } from 'react';

export interface InvoiceFormProps {
  onSubmit: (body: unknown) => Promise<void>;
}

interface Line { description: string; quantity: number; unitPrice: number; taxRate: 10 | 8; }

export const InvoiceForm: FC<InvoiceFormProps> = ({ onSubmit }) => {
  const today = new Date().toISOString().slice(0, 10);
  const [clientName, setClientName] = useState('');
  const [clientContact, setClientContact] = useState('');
  const [issuerRegistrationNumber, setIssuerRegistrationNumber] = useState('T1234567890123');
  const [bankAccount, setBankAccount] = useState('サンプル銀行 本店 普通 1234567');
  const [dueDate, setDueDate] = useState('');
  const [lines, setLines] = useState<Line[]>([{ description: '', quantity: 1, unitPrice: 0, taxRate: 10 }]);
  const [error, setError] = useState('');

  const update = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <form
      className="space-y-2 rounded-lg border bg-white p-4 shadow-sm"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({
          clientName, clientContact: clientContact || undefined, issuerName: 'サンプル個人事業主',
          issuerRegistrationNumber: issuerRegistrationNumber || undefined, bankAccount: bankAccount || undefined,
          issueDate: today, dueDate: dueDate || undefined, sentAt: null, lines,
        }).catch((err: Error) => setError(err.message));
      }}
    >
      <h3 className="font-bold">新規請求の作成</h3>
      <input required value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="取引先名" className="w-full rounded border p-2" />
      <input value={clientContact} onChange={(e) => setClientContact(e.target.value)} placeholder="取引先の連絡先（メール等）" className="w-full rounded border p-2" />
      <input value={issuerRegistrationNumber} onChange={(e) => setIssuerRegistrationNumber(e.target.value)} placeholder="登録番号（例 T1234567890123、空欄で警告が出ます）" className="w-full rounded border p-2" />
      <input value={bankAccount} onChange={(e) => setBankAccount(e.target.value)} placeholder="振込先（例 サンプル銀行 本店 普通 1234567、空欄で警告が出ます）" className="w-full rounded border p-2" />
      <label className="block text-sm">支払期限 <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="rounded border p-1" /></label>
      {lines.map((line, i) => (
        <div key={i} className="flex flex-wrap gap-1">
          <input required value={line.description} onChange={(e) => update(i, { description: e.target.value })} placeholder="品目" className="flex-1 rounded border p-1" />
          <input type="number" min="0" step="any" value={line.quantity} onChange={(e) => update(i, { quantity: Number(e.target.value) })} className="w-20 rounded border p-1" />
          <input type="number" min="0" value={line.unitPrice} onChange={(e) => update(i, { unitPrice: Number(e.target.value) })} className="w-28 rounded border p-1" />
          <select value={line.taxRate} onChange={(e) => update(i, { taxRate: Number(e.target.value) as 10 | 8 })} className="rounded border p-1">
            <option value={10}>10%</option><option value={8}>8%</option>
          </select>
          <button type="button" className="rounded bg-gray-200 px-2" onClick={() => setLines(lines.filter((_, j) => j !== i))}>削除</button>
        </div>
      ))}
      <button type="button" className="rounded bg-gray-200 px-3 py-1" onClick={() => setLines([...lines, { description: '', quantity: 1, unitPrice: 0, taxRate: 10 }])}>明細行を追加</button>
      {error && <p className="text-red-600">{error}</p>}
      <button type="submit" className="block rounded bg-blue-600 px-4 py-2 text-white">作成する</button>
    </form>
  );
};
