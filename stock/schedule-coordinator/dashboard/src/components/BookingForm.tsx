import { useState } from 'react';
import type { SlotDto } from '../lib/api.js';

export interface BookingFormProps {
  onCreate: (input: unknown) => Promise<void>;
  slots: SlotDto[];
}

export function BookingForm({ onCreate, slots }: BookingFormProps) {
  const today = new Date().toISOString().slice(0, 10);
  const [slotId, setSlotId] = useState('');
  const [date, setDate] = useState(today);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('11:00');
  const [title, setTitle] = useState('初回相談');
  const [counterpartName, setCounterpartName] = useState('');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const submit = async () => {
    setError('');
    setDone('');
    const slot = slots.find((s) => s.id === slotId);
    try {
      await onCreate({
        contact,
        counterpartName,
        date: slot ? slot.date : date,
        endTime: slot ? slot.endTime : endTime,
        slotId: slot ? slot.id : null,
        startTime: slot ? slot.startTime : startTime,
        status: 'tentative',
        title,
      });
      setDone('仮押さえで登録しました');
      setCounterpartName('');
      setContact('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '登録に失敗しました');
    }
  };

  return (
    <div className="rounded border bg-white p-3">
      <div className="font-bold">予約リクエストを登録（仮押さえ）</div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
        <label className="col-span-2">
          枠から選ぶ（選ぶと日時は枠に合います）
          <select className="w-full rounded border p-1" value={slotId} onChange={(e) => setSlotId(e.target.value)}>
            <option value="">枠を選ばない（日時を直接入力）</option>
            {slots.map((s) => (
              <option key={s.id} value={s.id}>{s.date} {s.startTime}〜{s.endTime}「{s.title}」</option>
            ))}
          </select>
        </label>
        {!slotId && (
          <>
            <label>日付<input type="date" className="w-full rounded border p-1" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label>件名<input className="w-full rounded border p-1" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label>開始<input type="time" className="w-full rounded border p-1" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label>
            <label>終了<input type="time" className="w-full rounded border p-1" value={endTime} onChange={(e) => setEndTime(e.target.value)} /></label>
          </>
        )}
        {slotId && (
          <label className="col-span-2">件名<input className="w-full rounded border p-1" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        )}
        <label>相手の名前<input className="w-full rounded border p-1" value={counterpartName} onChange={(e) => setCounterpartName(e.target.value)} placeholder="例: サンプル商事" /></label>
        <label>連絡先<input className="w-full rounded border p-1" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="メールやLINEなど" /></label>
      </div>
      <button type="button" className="mt-2 rounded bg-blue-600 px-3 py-1 text-white" onClick={() => void submit()}>仮押さえで登録</button>
      {error && <div className="mt-2 text-sm text-red-600">{error}</div>}
      {done && <div className="mt-2 text-sm text-green-700">{done}</div>}
    </div>
  );
}
