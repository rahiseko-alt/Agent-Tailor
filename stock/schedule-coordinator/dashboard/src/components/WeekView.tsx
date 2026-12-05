import type { WeekDayDto } from '../lib/api.js';

export interface WeekViewProps {
  days: WeekDayDto[];
  onDeleteSlot: (id: string) => void;
}

const availabilityStyle: Record<string, string> = {
  booked: 'border-red-300 bg-red-50',
  open: 'border-green-300 bg-green-50',
  past: 'border-gray-200 bg-gray-100 text-gray-400',
  tentative: 'border-amber-300 bg-amber-50',
};

const availabilityLabel: Record<string, string> = {
  booked: '確定済み',
  open: '空き',
  past: '終了',
  tentative: '仮押さえあり',
};

const statusLabel: Record<string, string> = {
  cancelled: 'キャンセル',
  confirmed: '確定',
  declined: '辞退',
  tentative: '仮押さえ',
};

export function WeekView({ days, onDeleteSlot }: WeekViewProps) {
  return (
    <div className="grid grid-cols-1 gap-2 md:grid-cols-7">
      {days.map((day) => (
        <div key={day.date} className="rounded border bg-white p-2">
          <div className="text-sm font-bold">
            {day.date.slice(5)}（{day.weekday}）
          </div>
          <div className="mt-2 space-y-2">
            {day.slots.map((slot) => (
              <div key={slot.id} className={`rounded border p-2 text-xs ${availabilityStyle[slot.availability]}`}>
                <div>{slot.startTime}〜{slot.endTime}</div>
                <div className="font-bold">{slot.title}</div>
                <div>{availabilityLabel[slot.availability]}</div>
                <button
                  type="button"
                  className="mt-1 text-red-600 underline"
                  onClick={() => { if (window.confirm('この枠を削除しますか？')) onDeleteSlot(slot.id); }}
                >
                  削除
                </button>
              </div>
            ))}
            {day.bookings.map((b) => (
              <div key={b.id} className="rounded border border-blue-300 bg-blue-50 p-2 text-xs">
                <div>{b.startTime}〜{b.endTime}</div>
                <div className="font-bold">{b.title}</div>
                <div>{b.counterpartName}（{statusLabel[b.status]}）</div>
              </div>
            ))}
            {day.slots.length === 0 && day.bookings.length === 0 && (
              <div className="text-xs text-gray-400">予定なし</div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
