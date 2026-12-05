import { describe, expect, it } from 'vitest';
import type { Booking, Slot } from '@schedule-tailor/shared';
import { findConfirmedConflicts, slotAvailability } from './analyze.js';
import { rangesOverlap } from './time-utils.js';

const slot: Slot = {
  createdAt: '2026-12-01T00:00:00.000Z',
  date: '2026-12-10',
  endTime: '11:00',
  id: 'slot-1',
  note: '',
  startTime: '10:00',
  title: '初回相談',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function booking(partial: Partial<Booking>): Booking {
  return {
    contact: 'sample@example.com',
    counterpartName: 'サンプル商事',
    createdAt: '2026-12-01T00:00:00.000Z',
    date: '2026-12-10',
    endTime: '11:00',
    id: 'booking-1',
    note: '',
    slotId: 'slot-1',
    startTime: '10:00',
    status: 'tentative',
    title: '初回相談',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

describe('rangesOverlap', () => {
  it('重なる時間帯は重なると判定する', () => {
    expect(rangesOverlap({ startTime: '10:00', endTime: '11:00' }, { startTime: '10:30', endTime: '11:30' })).toBe(true);
  });
  it('端同士が接するだけなら重ならない', () => {
    expect(rangesOverlap({ startTime: '10:00', endTime: '11:00' }, { startTime: '11:00', endTime: '12:00' })).toBe(false);
  });
  it('完全に外れていれば重ならない', () => {
    expect(rangesOverlap({ startTime: '09:00', endTime: '10:00' }, { startTime: '13:00', endTime: '14:00' })).toBe(false);
  });
});

describe('slotAvailability', () => {
  it('過去の枠は past', () => {
    expect(slotAvailability({ ...slot, date: '2026-12-01' }, [], '2026-12-05')).toBe('past');
  });
  it('予定が無ければ open', () => {
    expect(slotAvailability(slot, [], '2026-12-05')).toBe('open');
  });
  it('仮押さえがあれば tentative', () => {
    expect(slotAvailability(slot, [booking({})], '2026-12-05')).toBe('tentative');
  });
  it('確定があれば booked', () => {
    expect(slotAvailability(slot, [booking({ status: 'confirmed' })], '2026-12-05')).toBe('booked');
  });
  it('キャンセル済みは数えない', () => {
    expect(slotAvailability(slot, [booking({ status: 'cancelled' })], '2026-12-05')).toBe('open');
  });
});

describe('findConfirmedConflicts', () => {
  it('同じ時間の確定済みを衝突として返す', () => {
    const confirmed = booking({ id: 'booking-9', status: 'confirmed' });
    const target = { date: '2026-12-10', endTime: '11:00', id: 'booking-2', startTime: '10:30' };
    expect(findConfirmedConflicts(target, [confirmed])).toHaveLength(1);
  });
  it('自分自身は衝突に含めない', () => {
    const confirmed = booking({ id: 'booking-9', status: 'confirmed' });
    const target = { date: '2026-12-10', endTime: '11:00', id: 'booking-9', startTime: '10:00' };
    expect(findConfirmedConflicts(target, [confirmed])).toHaveLength(0);
  });
  it('仮押さえは衝突に含めない', () => {
    const tentative = booking({ id: 'booking-9', status: 'tentative' });
    const target = { date: '2026-12-10', endTime: '11:00', id: 'booking-2', startTime: '10:30' };
    expect(findConfirmedConflicts(target, [tentative])).toHaveLength(0);
  });
  it('別の日は衝突しない', () => {
    const confirmed = booking({ id: 'booking-9', status: 'confirmed', date: '2026-12-11' });
    const target = { date: '2026-12-10', endTime: '11:00', id: 'booking-2', startTime: '10:30' };
    expect(findConfirmedConflicts(target, [confirmed])).toHaveLength(0);
  });
});
