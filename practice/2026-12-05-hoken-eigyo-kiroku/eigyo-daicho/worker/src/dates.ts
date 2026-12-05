import { CONFIG } from './config';

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

/** 日本時間の今日を YYYY-MM-DD で返す。 */
export function todayLocal(now: Date): string {
  const t = new Date(now.getTime() + CONFIG.timeZoneOffsetHours * 3600_000);
  return t.toISOString().slice(0, 10);
}

/** 日本時間の今の日時（例: 2026-12-05T10:00:00+09:00）。台帳の「記録日時」に使う。 */
export function nowLocal(now: Date): string {
  const h = CONFIG.timeZoneOffsetHours;
  const t = new Date(now.getTime() + h * 3600_000).toISOString().slice(0, 19);
  const sign = h >= 0 ? '+' : '-';
  return `${t}${sign}${String(Math.abs(h)).padStart(2, '0')}:00`;
}

/** 曜日つき（例: 2026-12-05（土））。AI に今日を伝えるのに使う。 */
export function withWeekday(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z');
  return `${iso}（${WEEK[d.getUTCDay()]}）`;
}

/** 実在する日付か（2026-02-30 などを落とす）。 */
export function isValidIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 表示用（例: 12/9（火））。 */
export function shortDate(iso: string): string {
  if (!isValidIsoDate(iso)) return iso;
  const d = new Date(iso + 'T00:00:00Z');
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${WEEK[d.getUTCDay()]}）`;
}

/** 送信日から見て、ありえない遠さの日付か（2年より先・1年より前）。AI の読み違いを拾う。 */
export function isImplausible(iso: string, today: string): boolean {
  const days = (Date.parse(iso) - Date.parse(today)) / 86400_000;
  return days > 730 || days < -365;
}
