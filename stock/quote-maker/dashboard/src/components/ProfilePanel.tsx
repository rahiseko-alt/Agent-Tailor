import { useEffect, useState, type FC, type FormEvent } from 'react';
import type { BusinessProfile } from '../lib/api.js';
import { api } from '../lib/api.js';

export interface ProfilePanelProps {
  onSaved: () => void;
}

// The single customization point, edited on screen: business name,
// registration number, bank account, default valid days, terms note.
export const ProfilePanel: FC<ProfilePanelProps> = ({ onSaved }) => {
  const [form, setForm] = useState<BusinessProfile>({
    businessName: '', registrationNumber: '', bankAccount: '', defaultValidDays: 14, termsNote: '',
  });
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    void api.getProfile().then((p) => {
      if (p) setForm({ termsNote: '', registrationNumber: '', bankAccount: '', ...p });
      setLoaded(true);
    });
  }, []);

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const body: BusinessProfile = {
      businessName: form.businessName,
      registrationNumber: form.registrationNumber || undefined,
      bankAccount: form.bankAccount || undefined,
      defaultValidDays: Number(form.defaultValidDays) || 14,
      termsNote: form.termsNote || undefined,
    };
    await api.updateProfile(body);
    setMessage('保存しました。見積書の発行者情報と不足の警告に反映されます。');
    onSaved();
  };

  if (!loaded) return null;
  const input = 'w-full rounded border px-2 py-1';
  return (
    <section className="rounded-lg border bg-white p-4 shadow-sm">
      <h2 className="mb-1 font-bold">事業者プロフィール（顧客に合わせて変える所はここだけ）</h2>
      <p className="mb-3 text-sm text-gray-600">社名・登録番号・振込先・有効期限の既定日数・定型の取引条件は、すべてこの欄で変えます。見積書プレビューと不足の警告に使われます。</p>
      <form onSubmit={(e) => { void submit(e); }} className="grid gap-3 md:grid-cols-2">
        <label className="text-sm">事業者名<input className={input} value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} required /></label>
        <label className="text-sm">適格請求書の登録番号<input className={input} value={form.registrationNumber ?? ''} onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })} placeholder="例: T1234567890123" /></label>
        <label className="text-sm">振込先<input className={input} value={form.bankAccount ?? ''} onChange={(e) => setForm({ ...form, bankAccount: e.target.value })} placeholder="例: 〇〇銀行 本店 普通 1234567" /></label>
        <label className="text-sm">有効期限の既定日数（日）<input className={input} type="number" min={1} max={365} value={form.defaultValidDays} onChange={(e) => setForm({ ...form, defaultValidDays: Number(e.target.value) })} /></label>
        <label className="text-sm md:col-span-2">定型の取引条件（備考）<textarea className={input} value={form.termsNote ?? ''} onChange={(e) => setForm({ ...form, termsNote: e.target.value })} rows={2} /></label>
        <div className="md:col-span-2">
          <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-white">プロフィールを保存する</button>
          {message && <span className="ml-3 text-sm text-green-700">{message}</span>}
        </div>
      </form>
    </section>
  );
};
