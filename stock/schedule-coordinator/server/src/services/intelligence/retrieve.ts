import type { Booking, BookingStatus, Slot } from '@schedule-tailor/shared';

// retrieve: 条件に合う枠と予定を取り出す。

export function slotsInRange(slots: Slot[], from: string, to: string): Slot[] {
  return slots.filter((s) => s.date >= from && s.date <= to);
}

export function bookingsInRange(bookings: Booking[], from: string, to: string): Booking[] {
  return bookings.filter((b) => b.date >= from && b.date <= to);
}

export function bookingsByStatus(bookings: Booking[], status: BookingStatus): Booking[] {
  return bookings.filter((b) => b.status === status);
}

export function bookingsOn(bookings: Booking[], date: string): Booking[] {
  return bookings.filter((b) => b.date === date && b.status !== 'cancelled' && b.status !== 'declined');
}
