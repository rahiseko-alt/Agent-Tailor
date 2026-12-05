import { useEffect, useState } from 'react';
import type { SettingsDto } from '../lib/api.js';

export interface SettingsPanelProps {
  onSave: (input: unknown) => Promise<void>;
  settings: SettingsDto | null;
}

export function SettingsPanel({ onSave, settings }: SettingsPanelProps) {
  const [form, setForm] = useState<SettingsDto | null>(settings);
  const [done, setDone] = useState('');
  useEffect(() => { setForm(settings); }, [settings]);
  if (!form) return null;
  const set = (key: keyof SettingsDto, value: string | number) => setForm({ ...form, [key]: value });
  const save = async () => {
    await onSave({ ...form, defaultSlotMinutes: Number(form.defaultSlotMinutes) });
    setDone('保存しました');
  };
  return (
    <div className="rounded border bg-white p-3">
      <div className="font-bold">設定（顧客に合わせて変える所はここだけ）</div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
        <label>屋号・社名<input className="w-full rounded border p-1" value={form.businessName} onChange={(e) => set('businessName', e.target.value)} /></label>
        <label>自分の名前<input className="w-full rounded border p-1" value={form.ownerName} onChange={(e) => set('ownerName', e.target.value)} /></label>
        <label>枠の既定の長さ（分）<input type="number" className="w-full rounded border p-1" value={form.defaultSlotMinutes} onChange={(e) => set('defaultSlotMinutes', Number(e.target.value))} /></label>
        <label>署名<input className="w-full rounded border p-1" value={form.signature} onChange={(e) => set('signature', e.target.value)} /></label>
        <label>営業開始<input type="time" className="w-full rounded border p-1" value={form.businessStartTime} onChange={(e) => set('businessStartTime', e.target.value)} /></label>
        <label>営業終了<input type="time" className="w-full rounded border p-1" value={form.businessEndTime} onChange={(e) => set('businessEndTime', e.target.value)} /></label>
      </div>
      <button type="button" className="mt-2 rounded bg-blue-600 px-3 py-1 text-white" onClick={() => void save()}>設定を保存</button>
      {done && <span className="ml-2 text-sm text-green-700">{done}</span>}
    </div>
  );
}
