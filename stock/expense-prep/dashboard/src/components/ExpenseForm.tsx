import { useState } from 'react';
import { api } from '../lib/api.js';

export interface ExpenseFormProps {
  onCreated: () => void;
}

export function ExpenseForm({ onCreated }: ExpenseFormProps) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [payee, setPayee] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'bank' | 'cash' | 'owner'>('cash');
  const [hasReceipt, setHasReceipt] = useState(false);
  const [message, setMessage] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setMessage('');
    try {
      await api.createExpense({ amount: Number(amount), date, description, hasReceipt, payee, paymentMethod });
      setDescription(''); setPayee(''); setAmount('');
      setMessage('登録しました。科目は自動提案されました。');
      onCreated();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '登録に失敗しました');
    }
  }

  return (
    <form className="space-y-3 rounded border bg-white p-4" onSubmit={submit}>
      <h2 className="font-bold">新規登録</h2>
      <label className="block text-sm">日付<input className="mt-1 w-full rounded border p-2" onChange={(e) => setDate(e.target.value)} required type="date" value={date} /></label>
      <label className="block text-sm">摘要<input className="mt-1 w-full rounded border p-2" onChange={(e) => setDescription(e.target.value)} placeholder="例: 新幹線で出張" required value={description} /></label>
      <label className="block text-sm">支払先<input className="mt-1 w-full rounded border p-2" onChange={(e) => setPayee(e.target.value)} placeholder="例: JR東海" value={payee} /></label>
      <label className="block text-sm">金額（円）<input className="mt-1 w-full rounded border p-2" min="0" onChange={(e) => setAmount(e.target.value)} required type="number" value={amount} /></label>
      <label className="block text-sm">支払方法
        <select className="mt-1 w-full rounded border p-2" onChange={(e) => setPaymentMethod(e.target.value as 'bank' | 'cash' | 'owner')} value={paymentMethod}>
          <option value="cash">現金</option><option value="bank">普通預金</option><option value="owner">事業主借</option>
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm"><input checked={hasReceipt} onChange={(e) => setHasReceipt(e.target.checked)} type="checkbox" />領収書あり</label>
      <button className="rounded bg-blue-600 px-4 py-2 text-white" type="submit">登録する</button>
      {message ? <p className="text-sm">{message}</p> : null}
    </form>
  );
}
