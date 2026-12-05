import { useState } from 'react';
import { api, type StandardTerms } from '../lib/api.js';

export function StandardsPanel({ standards, onSaved }: { standards: StandardTerms; onSaved: (s: StandardTerms) => void }) {
  const [form, setForm] = useState<StandardTerms>(standards);
  const [message, setMessage] = useState('');

  const save = async () => {
    const saved = await api.updateStandards(form);
    onSaved(saved);
    setMessage('標準条件を保存しました。各記録の「再チェック」で新しい標準と照らし直せます。');
  };

  return (
    <section className="rounded border border-gray-300 bg-white p-4">
      <h2 className="mb-1 font-bold">自分の標準条件（変える所はここだけ）</h2>
      <p className="mb-3 text-sm text-gray-600">抜き出した条件は、この標準と照らし合わせて印を付けます。</p>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block text-sm">
          名前・屋号
          <input className="mt-1 w-full rounded border border-gray-300 px-2 py-1" value={form.businessName}
            onChange={(e) => setForm({ ...form, businessName: e.target.value })} />
        </label>
        <label className="block text-sm">
          支払いは納品・検収後（日以内）
          <input type="number" min={1} max={365} className="mt-1 w-full rounded border border-gray-300 px-2 py-1" value={form.paymentDueDays}
            onChange={(e) => setForm({ ...form, paymentDueDays: Number(e.target.value) })} />
        </label>
        <label className="block text-sm">
          無償の修正は（回まで）
          <input type="number" min={0} max={99} className="mt-1 w-full rounded border border-gray-300 px-2 py-1" value={form.maxRevisions}
            onChange={(e) => setForm({ ...form, maxRevisions: Number(e.target.value) })} />
        </label>
        <div className="space-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.allowRightsTransfer}
              onChange={(e) => setForm({ ...form, allowRightsTransfer: e.target.checked })} />
            著作権の譲渡を受け入れる
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.ndaRequired}
              onChange={(e) => setForm({ ...form, ndaRequired: e.target.checked })} />
            秘密保持の取り決めを必須にする
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.cancellationRequiresProgressPayment}
              onChange={(e) => setForm({ ...form, cancellationRequiresProgressPayment: e.target.checked })} />
            着手後の解約では進捗分の支払いが必要
          </label>
        </div>
      </div>
      <button type="button" onClick={save} className="mt-3 rounded bg-blue-700 px-4 py-2 text-white">標準条件を保存する</button>
      {message && <p className="mt-2 text-sm text-green-700">{message}</p>}
    </section>
  );
}
