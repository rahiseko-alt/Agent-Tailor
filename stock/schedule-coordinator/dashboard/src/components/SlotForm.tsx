import { useState } from 'react';

export interface SlotFormProps {
  defaultMinutes: number;
  onCreate: (input: { date: string; endTime: string; note: string; startTime: string; title: string }) => Promise<string[]>;
}

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number);
  const total = (h ?? 0) * 60 + (m ?? 0) + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function SlotForm({ defaultMinutes, onCreate }: SlotFormProps) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('11:00');
  const [title, setTitle] = useState('初回相談');
  const [note, setNote] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    try {
      const w = await onCreate({ date, endTime, note, startTime, title });
      setWarnings(w);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登録に失敗しました');
    }
  };

  return (
    <div className="rounded border bg-white p-3">
      <div className="font-bold">空き枠を登録</div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
        <label>日付<input type="date" className="w-full rounded border p-1" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>枠の名前<input className="w-full rounded border p-1" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>開始<input type="time" className="w-full rounded border p-1" value={startTime} onChange={(e) => { setStartTime(e.target.value); setEndTime(addMinutes(e.target.value, defaultMinutes)); }} /></label>
        <label>終了<input type="time" className="w-full rounded border p-1" value={endTime} onChange={(e) => setEndTime(e.target.value)} /></label>
        <label className="col-span-2">メモ<input className="w-full rounded border p-1" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <button type="button" className="mt-2 rounded bg-blue-600 px-3 py-1 text-white" onClick={() => void submit()}>枠を登録</button>
      {error && <div className="mt-2 text-sm text-red-600">{error}</div>}
      {warnings.length > 0 && (
        <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm">
          {warnings.map((w) => <div key={w}>{w}</div>)}
        </div>
      )}
    </div>
  );
}
