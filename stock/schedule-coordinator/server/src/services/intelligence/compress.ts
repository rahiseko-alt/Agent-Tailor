import type { Booking, Slot } from '@schedule-tailor/shared';
import { slotAvailability } from './analyze.js';
import { weekdayLabel } from './time-utils.js';

// compress: 週表示のために、1日分を枠と予定の並びにまとめる。

export interface DaySummary {
  bookings: Booking[];
  date: string;
  slots: Array<Slot & { availability: string }>;
  weekday: string;
}

export function compressDay(date: string, slots: Slot[], bookings: Booking[], today: string): DaySummary {
  const daySlots = slots
    .filter((s) => s.date === date)
    .sort((a, b) => (a.startTime < b.startTime ? -1 : 1))
    .map((s) => ({ ...s, availability: slotAvailability(s, bookings, today) }));
  const dayBookings = bookings
    .filter((b) => b.date === date && b.status !== 'cancelled' && b.status !== 'declined')
    .sort((a, b) => (a.startTime < b.startTime ? -1 : 1));
  return { bookings: dayBookings, date, slots: daySlots, weekday: weekdayLabel(date) };
}
