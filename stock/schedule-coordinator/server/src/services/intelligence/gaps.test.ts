import { describe, expect, it } from 'vitest';
import type { Booking, Slot } from '@schedule-tailor/shared';
import { detectGaps } from './gaps.js';

const today = '2026-12-05';
const tomorrow = '2026-12-06';

function slot(partial: Partial<Slot>): Slot {
  return {
    createdAt: '2026-12-01T00:00:00.000Z',
    date: '2026-12-10',
    endTime: '11:00',
    id: 'slot-1',
    note: '',
    startTime: '10:00',
    title: '初回相談',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

function booking(partial: Partial<Booking>): Booking {
  return {
    contact: 'sample@example.com',
    counterpartName: 'サンプル商事',
    createdAt: '2026-12-01T00:00:00.000Z',
    date: '2026-12-10',
    endTime: '11:00',
    id: 'booking-1',
    note: '',
    slotId: null,
    startTime: '10:00',
    status: 'tentative',
    title: '初回相談',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

describe('detectGaps', () => {
  it('重なる枠を SLOT_OVERLAP で出す', () => {
    const gaps = detectGaps(
      [slot({ id: 'a' }), slot({ id: 'b', startTime: '10:30', endTime: '11:30' })],
      [],
      today,
      tomorrow,
    );
    expect(gaps.some((g) => g.type === 'SLOT_OVERLAP')).toBe(true);
  });
  it('接するだけの枠は重なりとしない', () => {
    const gaps = detectGaps(
      [slot({ id: 'a' }), slot({ id: 'b', startTime: '11:00', endTime: '12:00' })],
      [],
      today,
      tomorrow,
    );
    expect(gaps.some((g) => g.type === 'SLOT_OVERLAP')).toBe(false);
  });
  it('確定同士の重なりを DOUBLE_BOOKING で出す', () => {
    const gaps = detectGaps(
      [],
      [
        booking({ id: 'b1', status: 'confirmed' }),
        booking({ id: 'b2', status: 'confirmed', startTime: '10:30', endTime: '11:30' }),
      ],
      today,
      tomorrow,
    );
    expect(gaps.filter((g) => g.type === 'DOUBLE_BOOKING')).toHaveLength(1);
  });
  it('明日の仮押さえを TENTATIVE_TOMORROW で出す', () => {
    const gaps = detectGaps([], [booking({ date: tomorrow, status: 'tentative' })], today, tomorrow);
    expect(gaps.some((g) => g.type === 'TENTATIVE_TOMORROW')).toBe(true);
  });
  it('連絡先なしを NO_CONTACT で出す', () => {
    const gaps = detectGaps([], [booking({ contact: ' ', status: 'confirmed' })], today, tomorrow);
    expect(gaps.some((g) => g.type === 'NO_CONTACT')).toBe(true);
  });
  it('過去の枠を PAST_SLOT で出す', () => {
    const gaps = detectGaps([slot({ date: '2026-12-01' })], [], today, tomorrow);
    expect(gaps.some((g) => g.type === 'PAST_SLOT')).toBe(true);
  });
  it('問題が無ければ空', () => {
    const gaps = detectGaps([slot({})], [booking({ status: 'confirmed' })], today, tomorrow);
    expect(gaps).toHaveLength(0);
  });
});
