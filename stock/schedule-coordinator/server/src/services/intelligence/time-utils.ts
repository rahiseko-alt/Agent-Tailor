// 日付と時刻の計算。日付は YYYY-MM-DD、時刻は HH:mm の文字列で統一する。

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function addMinutes(time: string, minutes: number): string {
  return minutesToTime(timeToMinutes(time) + minutes);
}

// 同じ日の中で、2つの時間帯が重なるか（端同士が接するだけなら重ならない）。
export function rangesOverlap(
  a: { endTime: string; startTime: string },
  b: { endTime: string; startTime: string },
): boolean {
  return timeToMinutes(a.startTime) < timeToMinutes(b.endTime)
    && timeToMinutes(b.startTime) < timeToMinutes(a.endTime);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toDateString(d);
}

export function toDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayString(): string {
  return toDateString(new Date());
}

// その日を含む週の月曜日を返す。
export function weekStartOf(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  const dow = d.getDay(); // 0=日曜
  const diff = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + diff);
  return toDateString(d);
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

export function weekdayLabel(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  return WEEKDAYS[d.getDay()] ?? '';
}

// 「2026-12-10（木）10:00〜11:00」の形にする。
export function formatWhen(item: { date: string; endTime: string; startTime: string }): string {
  const [y, m, d] = item.date.split('-');
  return `${y}年${Number(m)}月${Number(d)}日（${weekdayLabel(item.date)}）${item.startTime}〜${item.endTime}`;
}
