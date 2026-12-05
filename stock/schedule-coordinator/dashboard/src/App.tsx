import { useCallback, useEffect, useState } from 'react';
import type { BookingDto, SettingsDto, SlotDto, WeekDataDto } from './lib/api.js';
import { api, AuthRequiredError, downloadFile, hasToken, loadStoredToken, setToken } from './lib/api.js';
import { BookingForm } from './components/BookingForm.js';
import { BookingList } from './components/BookingList.js';
import { GapPanel } from './components/GapPanel.js';
import { MessagePanel } from './components/MessagePanel.js';
import { SettingsPanel } from './components/SettingsPanel.js';
import { SlotForm } from './components/SlotForm.js';
import { SummaryCards } from './components/SummaryCards.js';
import { WeekView } from './components/WeekView.js';

function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function thisMonday(): string {
  const now = new Date();
  const dow = now.getDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  now.setDate(now.getDate() + diff);
  return now.toISOString().slice(0, 10);
}

export function App() {
  const [weekStart, setWeekStart] = useState(thisMonday());
  const [week, setWeek] = useState<WeekDataDto | null>(null);
  const [slots, setSlots] = useState<SlotDto[]>([]);
  const [bookings, setBookings] = useState<BookingDto[]>([]);
  const [settings, setSettings] = useState<SettingsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [needsToken, setNeedsToken] = useState(() => { loadStoredToken(); return !hasToken(); });
  const [tokenInput, setTokenInput] = useState('');

  const reload = useCallback(async () => {
    try {
      const [w, s, b, st] = await Promise.all([
        api.getWeek(weekStart),
        api.getSlots(),
        api.getBookings(),
        api.getSettings(),
      ]);
      setWeek(w);
      setSlots(s);
      setBookings(b);
      setSettings(st);
      setError('');
    } catch (err) {
      if (err instanceof AuthRequiredError) { setNeedsToken(true); return; }
      setError(err instanceof Error ? err.message : '読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  }, [weekStart]);

  useEffect(() => { void reload(); }, [reload]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作に失敗しました');
    }
  };

  if (needsToken) {
    return (
      <div className="mx-auto max-w-md space-y-4 bg-gray-50 p-4">
        <h1 className="text-2xl font-bold">日程調整</h1>
        <form
          className="space-y-3 rounded border bg-white p-4"
          onSubmit={(event) => {
            event.preventDefault();
            setToken(tokenInput.trim());
            setNeedsToken(false);
            void reload();
          }}
        >
          <p className="text-sm text-gray-600">サーバーの起動ログに出る「ログイン用トークン」を入力してください。</p>
          <label className="block text-sm">トークン<input className="mt-1 w-full rounded border p-2" onChange={(e) => setTokenInput(e.target.value)} value={tokenInput} /></label>
          <button className="rounded bg-blue-600 px-4 py-2 text-white" type="submit">開く</button>
        </form>
      </div>
    );
  }

  if (loading) return <div className="p-4">読み込み中です</div>;

  return (
    <div className="mx-auto max-w-7xl space-y-4 bg-gray-50 p-4">
      <header>
        <h1 className="text-2xl font-bold">日程調整</h1>
        <p className="text-sm text-gray-600">
          空き枠の提示、仮押さえと確定、案内文とリマインド文の作成を1つにした、個人事業主向けの道具です。送信はせず、文面はコピーして使います。
          {settings && <span>（{settings.businessName} / {settings.ownerName}）</span>}
        </p>
      </header>

      {error && <div className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      <SummaryCards analysis={week?.analysis ?? null} />
      <GapPanel gaps={week?.gaps ?? []} />

      <div className="flex items-center space-x-2">
        <button type="button" className="rounded border bg-white px-2 py-1" onClick={() => setWeekStart(shiftDate(weekStart, -7))}>前の週</button>
        <button type="button" className="rounded border bg-white px-2 py-1" onClick={() => setWeekStart(thisMonday())}>今週</button>
        <button type="button" className="rounded border bg-white px-2 py-1" onClick={() => setWeekStart(shiftDate(weekStart, 7))}>次の週</button>
        <span className="text-sm">{week?.week?.weekStart} 〜 {week?.week?.weekEnd}</span>
        <button type="button" className="ml-auto rounded bg-gray-700 px-3 py-1 text-white" onClick={() => void act(() => downloadFile('/api/schedule/export/csv', 'schedule.csv'))}>確定予定をCSVで出す（カレンダー取込用）</button>
      </div>

      {week?.week ? (
        <WeekView days={week.week.days} onDeleteSlot={(id) => void act(() => api.deleteSlot(id))} />
      ) : (
        <div className="rounded border bg-white p-3 text-sm text-gray-400">週の表示がありません</div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SlotForm
          defaultMinutes={settings?.defaultSlotMinutes ?? 60}
          onCreate={async (input) => {
            const result = await api.createSlot(input);
            await reload();
            return result.warnings;
          }}
        />
        <BookingForm slots={slots} onCreate={async (input) => { await api.createBooking(input); await reload(); }} />
      </div>

      <BookingList
        bookings={bookings}
        onChangeStatus={async (id, status) => { await act(() => api.changeStatus(id, status)); }}
        onDelete={async (id) => { await act(() => api.deleteBooking(id)); }}
      />

      <MessagePanel bookings={bookings} slots={slots} />

      <SettingsPanel settings={settings} onSave={async (input) => { await api.updateSettings(input); await reload(); }} />
    </div>
  );
}
