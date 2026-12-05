import type { Booking, WeekView } from '@schedule-tailor/shared';
import { compressDay } from './compress.js';
import { addDays } from './time-utils.js';

// format: 週表示と、カレンダー取込用CSVの形に整える。

export function formatWeekView(
  weekStart: string,
  slots: Parameters<typeof compressDay>[1],
  bookings: Booking[],
  today: string,
): WeekView {
  const days = [] as WeekView['days'];
  for (let i = 0; i < 7; i += 1) {
    const date = addDays(weekStart, i);
    const day = compressDay(date, slots, bookings, today);
    days.push({
      bookings: day.bookings,
      date: day.date,
      slots: day.slots as WeekView['days'][number]['slots'],
      weekday: day.weekday,
    });
  }
  return { days, weekEnd: addDays(weekStart, 6), weekStart };
}

function csvCell(value: string): string {
  // CSVインジェクション対策: 数式として解釈されうる先頭文字には ' を付ける。
  const text = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// カレンダー取込用: 件名、開始、終了、相手
export function formatCalendarCsv(bookings: Booking[]): string {
  const confirmed = bookings
    .filter((b) => b.status === 'confirmed')
    .sort((a, b) => (a.date === b.date ? (a.startTime < b.startTime ? -1 : 1) : a.date < b.date ? -1 : 1));
  const lines = ['件名,開始,終了,相手'];
  for (const b of confirmed) {
    lines.push(
      [b.title, `${b.date} ${b.startTime}`, `${b.date} ${b.endTime}`, b.counterpartName]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\n');
}
