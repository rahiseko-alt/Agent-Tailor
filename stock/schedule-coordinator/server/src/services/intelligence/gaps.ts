import type { Booking, Gap, Slot } from '@schedule-tailor/shared';
import { findConfirmedConflicts } from './analyze.js';
import { formatWhen, rangesOverlap } from './time-utils.js';

// gaps: 重なり・二重確定・連絡先なし・明日の仮押さえなどを警告として出す。

export function detectGaps(slots: Slot[], bookings: Booking[], today: string, tomorrow: string): Gap[] {
  const gaps: Gap[] = [];

  // 枠同士の重なり
  const futureSlots = slots.filter((s) => s.date >= today);
  for (let i = 0; i < futureSlots.length; i += 1) {
    for (let j = i + 1; j < futureSlots.length; j += 1) {
      const a = futureSlots[i] as Slot;
      const b = futureSlots[j] as Slot;
      if (a.date === b.date && rangesOverlap(a, b)) {
        gaps.push({
          bookingId: null,
          message: `枠が重なっています: ${formatWhen(a)}「${a.title}」と ${b.startTime}〜${b.endTime}「${b.title}」`,
          slotId: a.id,
          type: 'SLOT_OVERLAP',
        });
      }
    }
  }

  // 過去の枠
  for (const slot of slots) {
    if (slot.date < today) {
      gaps.push({
        bookingId: null,
        message: `終了した枠が残っています: ${formatWhen(slot)}「${slot.title}」`,
        slotId: slot.id,
        type: 'PAST_SLOT',
      });
    }
  }

  // 確定済み同士の重なり（二重確定）
  const confirmed = bookings.filter((b) => b.status === 'confirmed');
  for (const booking of confirmed) {
    const conflicts = findConfirmedConflicts(booking, confirmed).filter((c) => c.id > booking.id);
    for (const conflict of conflicts) {
      gaps.push({
        bookingId: booking.id,
        message: `確定した予定が重なっています: ${formatWhen(booking)}「${booking.title}」（${booking.counterpartName}）と「${conflict.title}」（${conflict.counterpartName}）`,
        slotId: null,
        type: 'DOUBLE_BOOKING',
      });
    }
  }

  // 連絡先なし（確定・仮押さえのみ）
  for (const booking of bookings) {
    if ((booking.status === 'confirmed' || booking.status === 'tentative') && !booking.contact.trim()) {
      gaps.push({
        bookingId: booking.id,
        message: `連絡先が未入力です: ${formatWhen(booking)}「${booking.title}」（${booking.counterpartName}）。案内文を送る前に要確認です`,
        slotId: null,
        type: 'NO_CONTACT',
      });
    }
  }

  // 明日なのに仮押さえのまま
  for (const booking of bookings) {
    if (booking.status === 'tentative' && booking.date === tomorrow) {
      gaps.push({
        bookingId: booking.id,
        message: `明日 ${booking.startTime}〜${booking.endTime}「${booking.title}」（${booking.counterpartName}）が仮押さえのままです。確定するか要確認です`,
        slotId: null,
        type: 'TENTATIVE_TOMORROW',
      });
    }
  }

  return gaps;
}
