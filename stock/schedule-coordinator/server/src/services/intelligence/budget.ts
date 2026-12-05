import type { Booking, Settings, Slot } from '@schedule-tailor/shared';
import { addDays, timeToMinutes } from './time-utils.js';

// budget: 営業時間に対して、枠と確定予定がどれだけ埋めているかを計算する。

export interface DayCapacity {
  bookedMinutes: number;
  businessMinutes: number;
  date: string;
  slotMinutes: number;
}

export function computeWeekCapacity(
  settings: Settings,
  slots: Slot[],
  bookings: Booking[],
  weekStart: string,
): DayCapacity[] {
  const businessMinutes = Math.max(
    0,
    timeToMinutes(settings.businessEndTime) - timeToMinutes(settings.businessStartTime),
  );
  const days: DayCapacity[] = [];
  for (let i = 0; i < 7; i += 1) {
    const date = addDays(weekStart, i);
    const slotMinutes = slots
      .filter((s) => s.date === date)
      .reduce((sum, s) => sum + (timeToMinutes(s.endTime) - timeToMinutes(s.startTime)), 0);
    const bookedMinutes = bookings
      .filter((b) => b.date === date && b.status === 'confirmed')
      .reduce((sum, b) => sum + (timeToMinutes(b.endTime) - timeToMinutes(b.startTime)), 0);
    days.push({ bookedMinutes, businessMinutes, date, slotMinutes });
  }
  return days;
}
