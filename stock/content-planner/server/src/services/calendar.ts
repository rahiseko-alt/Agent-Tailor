import type { Draft } from "@content-planner/shared";

// 投稿カレンダー（月表示）を週（月曜始まり）の行で組み立て、
// 下書きが1件も入っていない週を「発信が止まっている週」として検出する。

export interface CalendarDay {
  date: string;
  inMonth: boolean;
  drafts: Draft[];
}

export interface CalendarWeek {
  start: string;
  end: string;
  days: CalendarDay[];
  idle: boolean;
}

function toKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = `${d.getUTCMonth() + 1}`.padStart(2, "0");
  const day = `${d.getUTCDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function buildMonthCalendar(year: number, month: number, drafts: Draft[]): CalendarWeek[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const last = new Date(Date.UTC(year, month, 0));
  // 月曜始まり: 月の初日を含む週の月曜日まで戻る
  const start = new Date(first);
  const dow = (start.getUTCDay() + 6) % 7; // 月曜=0
  start.setUTCDate(start.getUTCDate() - dow);

  const byDate = new Map<string, Draft[]>();
  for (const d of drafts) {
    const list = byDate.get(d.scheduledDate) ?? [];
    list.push(d);
    byDate.set(d.scheduledDate, list);
  }

  const weeks: CalendarWeek[] = [];
  const cursor = new Date(start);
  while (cursor <= last) {
    const days: CalendarDay[] = [];
    for (let i = 0; i < 7; i++) {
      const key = toKey(cursor);
      days.push({
        date: key,
        inMonth: cursor.getUTCMonth() === month - 1,
        drafts: byDate.get(key) ?? [],
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    const idle = !days.some((d) => d.inMonth && d.drafts.length > 0);
    weeks.push({ start: days[0].date, end: days[6].date, days, idle });
  }
  return weeks;
}

export function findIdleWeeks(weeks: CalendarWeek[]): CalendarWeek[] {
  return weeks.filter((w) => w.idle);
}

export function todayKey(now = new Date()): string {
  return toKey(now);
}

export { parseKey };
