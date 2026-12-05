import { useState } from 'react';
import type { BookingDto, MessageDto, SlotDto } from '../lib/api.js';
import { api } from '../lib/api.js';

export interface MessagePanelProps {
  bookings: BookingDto[];
  slots: SlotDto[];
}

function MessageView({ message }: { message: MessageDto }) {
  const [tab, setTab] = useState<'email' | 'line'>('email');
  const [copied, setCopied] = useState('');
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied('コピーしました');
  };
  return (
    <div className="mt-2">
      <div className="space-x-2 text-sm">
        <button type="button" className={tab === 'email' ? 'font-bold underline' : ''} onClick={() => setTab('email')}>メール形式</button>
        <button type="button" className={tab === 'line' ? 'font-bold underline' : ''} onClick={() => setTab('line')}>LINE形式</button>
      </div>
      {tab === 'email' && (
        <div className="mt-1">
          <div className="text-sm font-bold">件名: {message.email.subject}</div>
          <pre className="mt-1 whitespace-pre-wrap rounded border bg-gray-50 p-2 text-sm">{message.email.body}</pre>
          <button type="button" className="mt-1 rounded bg-blue-600 px-2 py-0.5 text-sm text-white" onClick={() => void copy(`件名: ${message.email.subject}\n\n${message.email.body}`)}>メール文をコピー</button>
        </div>
      )}
      {tab === 'line' && (
        <div className="mt-1">
          <pre className="mt-1 whitespace-pre-wrap rounded border bg-gray-50 p-2 text-sm">{message.line.body}</pre>
          <button type="button" className="mt-1 rounded bg-blue-600 px-2 py-0.5 text-sm text-white" onClick={() => void copy(message.line.body)}>LINE文をコピー</button>
        </div>
      )}
      {copied && <div className="mt-1 text-sm text-green-700">{copied}</div>}
      {message.needsCheck.length > 0 && (
        <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm">
          {message.needsCheck.map((n) => <div key={n}>要確認: {n}</div>)}
        </div>
      )}
      <div className="mt-1 text-xs text-gray-500">送信はしません。コピーして、メールやLINEに貼って使ってください。</div>
    </div>
  );
}

export function MessagePanel({ bookings, slots }: MessagePanelProps) {
  const [counterpartName, setCounterpartName] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [guide, setGuide] = useState<MessageDto | null>(null);
  const [reminder, setReminder] = useState<MessageDto | null>(null);
  const [reminderFor, setReminderFor] = useState('');
  const [error, setError] = useState('');

  const makeGuide = async () => {
    setError('');
    try {
      setGuide(await api.guide(counterpartName, selected));
    } catch (err) {
      setError(err instanceof Error ? err.message : '文面の生成に失敗しました');
    }
  };

  const makeReminder = async (booking: BookingDto) => {
    setError('');
    try {
      setReminder(await api.getReminder(booking.id));
      setReminderFor(`${booking.date}「${booking.title}」${booking.counterpartName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '文面の生成に失敗しました');
    }
  };

  const activeBookings = bookings.filter((b) => b.status === 'confirmed' || b.status === 'tentative');

  return (
    <div className="rounded border bg-white p-3">
      <div className="font-bold">案内文の生成（候補日時のご案内）</div>
      <div className="mt-2 text-sm">
        <label>相手の名前<input className="ml-2 rounded border p-1" value={counterpartName} onChange={(e) => setCounterpartName(e.target.value)} placeholder="例: サンプル商事" /></label>
      </div>
      <div className="mt-2 space-y-1 text-sm">
        {slots.map((s) => (
          <label key={s.id} className="block">
            <input
              type="checkbox"
              className="mr-2"
              checked={selected.includes(s.id)}
              onChange={(e) => setSelected(e.target.checked ? [...selected, s.id] : selected.filter((id) => id !== s.id))}
            />
            {s.date} {s.startTime}〜{s.endTime}「{s.title}」
          </label>
        ))}
        {slots.length === 0 && <div className="text-gray-400">枠がありません</div>}
      </div>
      <button type="button" className="mt-2 rounded bg-blue-600 px-3 py-1 text-white" onClick={() => void makeGuide()}>案内文を作る</button>
      {guide && <MessageView message={guide} />}

      <div className="mt-4 border-t pt-3">
        <div className="font-bold">前日のリマインド文</div>
        <div className="mt-2 space-y-1 text-sm">
          {activeBookings.map((b) => (
            <div key={b.id}>
              {b.date} {b.startTime}〜{b.endTime}「{b.title}」{b.counterpartName}
              <button type="button" className="ml-2 rounded bg-gray-600 px-2 py-0.5 text-white" onClick={() => void makeReminder(b)}>リマインド文を作る</button>
            </div>
          ))}
          {activeBookings.length === 0 && <div className="text-gray-400">対象の予定がありません</div>}
        </div>
        {reminder && (
          <div className="mt-2">
            <div className="text-sm">対象: {reminderFor}</div>
            <MessageView message={reminder} />
          </div>
        )}
      </div>
      {error && <div className="mt-2 text-sm text-red-600">{error}</div>}
    </div>
  );
}
