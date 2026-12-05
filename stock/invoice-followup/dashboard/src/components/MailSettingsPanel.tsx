import { useEffect, useState, type FC, type FormEvent } from 'react';
import type { SmtpSettingsStatus } from '../lib/api.js';
import { api } from '../lib/api.js';

export interface MailSettingsPanelProps {
  onSaved?: () => void;
}

export const MailSettingsPanel: FC<MailSettingsPanelProps> = ({ onSaved }) => {
  const [status, setStatus] = useState<SmtpSettingsStatus | null>(null);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('587');
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [fromName, setFromName] = useState('');
  const [fromAddress, setFromAddress] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.getSmtp().then((s) => {
      setStatus(s);
      if (s.configured) {
        setHost(s.host ?? ''); setPort(String(s.port ?? 587)); setUser(s.user ?? '');
        setFromName(s.fromName ?? ''); setFromAddress(s.fromAddress ?? '');
      }
    }).catch((e: Error) => setError(e.message));
  }, []);

  const submit = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault();
    setMessage(''); setError('');
    try {
      const saved = await api.updateSmtp({
        host, port: Number(port), user,
        ...(password ? { password } : {}),
        fromName, fromAddress,
      });
      setStatus(saved);
      setPassword('');
      setMessage('メール送信設定を保存しました。パスワードは保存済みです（画面には再表示しません）。');
      onSaved?.();
    } catch (e) { setError((e as Error).message); }
  };

  const inputClass = 'w-full rounded border p-2 text-sm';
  return (
    <section className="rounded-lg border bg-white p-4 shadow-sm">
      <h2 className="mb-1 font-bold">メール送信設定（SMTP）</h2>
      <p className="mb-2 text-sm text-gray-600">
        {status?.configured
          ? '設定済みです。フォロー文面をメールで実送信できます。'
          : '未設定です。未設定の間はメール送信できません（文面の生成とコピーはできます）。'}
        {' '}パスワードはサーバー側に保存され、画面には再表示されません。
      </p>
      <form onSubmit={(ev) => { void submit(ev); }} className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm">SMTPホスト
          <input required value={host} onChange={(e) => setHost(e.target.value)} className={inputClass} placeholder="smtp.example.com" />
        </label>
        <label className="text-sm">ポート
          <input required type="number" min={1} max={65535} value={port} onChange={(e) => setPort(e.target.value)} className={inputClass} />
        </label>
        <label className="text-sm">ユーザー名
          <input required value={user} onChange={(e) => setUser(e.target.value)} className={inputClass} />
        </label>
        <label className="text-sm">パスワード
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass}
            placeholder={status?.hasPassword ? '保存済み（変更する場合のみ入力）' : 'パスワードを入力'} />
        </label>
        <label className="text-sm">差出人名
          <input required value={fromName} onChange={(e) => setFromName(e.target.value)} className={inputClass} />
        </label>
        <label className="text-sm">差出人アドレス
          <input required type="email" value={fromAddress} onChange={(e) => setFromAddress(e.target.value)} className={inputClass} />
        </label>
        <div className="sm:col-span-2">
          <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">設定を保存する</button>
        </div>
      </form>
      {message && <p className="mt-2 text-sm text-green-700">{message}</p>}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </section>
  );
};
