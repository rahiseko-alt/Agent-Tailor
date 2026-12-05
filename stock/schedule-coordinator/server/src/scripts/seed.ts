import { randomUUID } from 'node:crypto';
import { DefaultSettings } from '@schedule-tailor/shared';
import type { Booking, Slot } from '@schedule-tailor/shared';
import { saveStore } from '../lib/store.js';
import { addDays, todayString } from '../services/intelligence/time-utils.js';

// 見本データ（すべて架空）。実行日からの相対日付で入れるので、いつ動かしても
// 「明日の仮押さえ」「今週の確定」などが画面で確かめられる。
const today = todayString();
const now = new Date().toISOString();

function slot(date: string, startTime: string, endTime: string, title: string): Slot {
  return {
    createdAt: now,
    date,
    endTime,
    id: randomUUID(),
    note: '',
    startTime,
    title,
    updatedAt: now,
  };
}

function booking(partial: Partial<Booking> & Pick<Booking, 'date' | 'startTime' | 'endTime' | 'title' | 'counterpartName' | 'status'>): Booking {
  return {
    contact: '',
    createdAt: now,
    id: randomUUID(),
    note: '',
    slotId: null,
    updatedAt: now,
    ...partial,
  };
}

const slotTomorrowAm = slot(addDays(today, 1), '10:00', '11:00', '初回相談');
const slotTomorrowPm = slot(addDays(today, 1), '14:00', '15:00', '初回相談');
const slotDay3 = slot(addDays(today, 3), '13:00', '14:00', '打ち合わせ');
const slotNextWeek = slot(addDays(today, 7), '10:00', '11:00', '初回相談');

const slots: Slot[] = [slotTomorrowAm, slotTomorrowPm, slotDay3, slotNextWeek];

const bookings: Booking[] = [
  booking({
    contact: 'sample@example.com',
    counterpartName: 'サンプル商事',
    date: slotDay3.date,
    endTime: slotDay3.endTime,
    slotId: slotDay3.id,
    startTime: slotDay3.startTime,
    status: 'confirmed',
    title: '打ち合わせ',
  }),
  booking({
    contact: '',
    counterpartName: '見本デザイン',
    date: slotTomorrowAm.date,
    endTime: slotTomorrowAm.endTime,
    slotId: slotTomorrowAm.id,
    startTime: slotTomorrowAm.startTime,
    status: 'tentative',
    title: '初回相談',
  }),
];

await saveStore({
  bookings,
  settings: { ...DefaultSettings, updatedAt: now },
  slots,
});
console.log(`seeded: slots=${slots.length} bookings=${bookings.length} (base date ${today})`);
