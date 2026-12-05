import { describe, expect, it } from 'vitest';
import { DefaultSettings } from '@schedule-tailor/shared';
import type { Booking, Settings, Slot } from '@schedule-tailor/shared';
import { formatCalendarCsv } from './format.js';
import { synthesizeGuide, synthesizeReminder } from './synthesize.js';

const settings: Settings = { ...DefaultSettings, updatedAt: '2026-12-01T00:00:00.000Z' };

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
    date: '2026-12-06',
    endTime: '11:00',
    id: 'booking-1',
    note: '',
    slotId: 'slot-1',
    startTime: '10:00',
    status: 'confirmed',
    title: '初回相談',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

describe('synthesizeGuide', () => {
  it('メール形式に候補と署名が入る', () => {
    const guide = synthesizeGuide(settings, 'サンプル商事', [slot]);
    expect(guide.email.subject).toContain('日程調整');
    expect(guide.email.body).toContain('2026年12月10日');
    expect(guide.email.body).toContain('10:00〜11:00');
    expect(guide.email.body).toContain(settings.signature);
    expect(guide.needsCheck).toHaveLength(0);
  });
  it('LINE形式は短い案内になる', () => {
    const guide = synthesizeGuide(settings, 'サンプル商事', [slot]);
    expect(guide.line.body).toContain('候補日時');
    expect(guide.line.body).toContain('1.');
  });
  it('候補が無ければ要確認を出す', () => {
    const guide = synthesizeGuide(settings, 'サンプル商事', []);
    expect(guide.needsCheck.length).toBeGreaterThan(0);
  });
});

describe('synthesizeReminder', () => {
  it('確定済みなら要確認なしで文面ができる', () => {
    const reminder = synthesizeReminder(settings, booking({}));
    expect(reminder.email.body).toContain('明日の予定');
    expect(reminder.needsCheck).toHaveLength(0);
  });
  it('仮押さえのままなら要確認を出す', () => {
    const reminder = synthesizeReminder(settings, booking({ status: 'tentative' }));
    expect(reminder.needsCheck.length).toBeGreaterThan(0);
  });
  it('連絡先が無ければ要確認を出す', () => {
    const reminder = synthesizeReminder(settings, booking({ contact: '' }));
    expect(reminder.needsCheck.some((n) => n.includes('連絡先'))).toBe(true);
  });
});

describe('formatCalendarCsv', () => {
  it('見出しと確定分だけが出る', () => {
    const csv = formatCalendarCsv([
      booking({}),
      booking({ id: 'booking-2', status: 'tentative', title: '仮の相談' }),
    ]);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('件名,開始,終了,相手');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('2026-12-06 10:00');
    expect(lines[1]).toContain('サンプル商事');
  });
});
