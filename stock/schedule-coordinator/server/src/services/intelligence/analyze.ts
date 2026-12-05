import type { Booking, Slot, SlotAvailability } from '@schedule-tailor/shared';
import { rangesOverlap } from './time-utils.js';

// analyze: 枠の空き状態の判定と、全体の集計。

export function slotAvailability(slot: Slot, bookings: Booking[], today: string): SlotAvailability {
  if (slot.date < today) return 'past';
  const related = bookings.filter(
    (b) => b.slotId === slot.id && (b.status === 'confirmed' || b.status === 'tentative'),
  );
  if (related.some((b) => b.status === 'confirmed')) return 'booked';
  if (related.length > 0) return 'tentative';
  return 'open';
}

export interface ScheduleAnalysis {
  confirmedCount: number;
  openSlotCount: number;
  pastSlotCount: number;
  tentativeCount: number;
  tomorrowTentativeCount: number;
  totalBookingCount: number;
  totalSlotCount: number;
}

export function analyzeSchedule(slots: Slot[], bookings: Booking[], today: string, tomorrow: string): ScheduleAnalysis {
  const active = bookings.filter((b) => b.status === 'confirmed' || b.status === 'tentative');
  return {
    confirmedCount: bookings.filter((b) => b.status === 'confirmed').length,
    openSlotCount: slots.filter((s) => slotAvailability(s, bookings, today) === 'open').length,
    pastSlotCount: slots.filter((s) => s.date < today).length,
    tentativeCount: bookings.filter((b) => b.status === 'tentative').length,
    tomorrowTentativeCount: bookings.filter(
      (b) => b.status === 'tentative' && b.date === tomorrow,
    ).length,
    totalBookingCount: active.length,
    totalSlotCount: slots.length,
  };
}

// 確定しようとする予定が、すでに確定済みの別の予定と重なる先を返す。
export function findConfirmedConflicts(
  target: { date: string; endTime: string; id?: string; startTime: string },
  bookings: Booking[],
): Booking[] {
  return bookings.filter(
    (b) =>
      b.status === 'confirmed'
      && b.id !== target.id
      && b.date === target.date
      && rangesOverlap(target, b),
  );
}
