import type { Booking, Gap, Settings, Slot, WeekView } from '@schedule-tailor/shared';
import { analyzeSchedule } from './analyze.js';
import type { ScheduleAnalysis } from './analyze.js';
import { computeWeekCapacity } from './budget.js';
import type { DayCapacity } from './budget.js';
import { formatWeekView } from './format.js';
import { detectGaps } from './gaps.js';
import { addDays, weekStartOf } from './time-utils.js';

// pipeline: analyze → budget → retrieve → gaps → compress → synthesize → format の順に進める。
// 途中の段が失敗しても、残りの結果は返す（graceful degradation）。

export interface PipelineResult {
  analysis: ScheduleAnalysis | null;
  capacity: DayCapacity[];
  gaps: Gap[];
  week: WeekView | null;
}

export function runPipeline(
  settings: Settings,
  slots: Slot[],
  bookings: Booking[],
  today: string,
  baseDate: string,
): PipelineResult {
  const tomorrow = addDays(today, 1);
  const weekStart = weekStartOf(baseDate);

  let analysis: ScheduleAnalysis | null = null;
  try {
    analysis = analyzeSchedule(slots, bookings, today, tomorrow);
  } catch {
    analysis = null;
  }

  let capacity: DayCapacity[] = [];
  try {
    capacity = computeWeekCapacity(settings, slots, bookings, weekStart);
  } catch {
    capacity = [];
  }

  let gaps: Gap[] = [];
  try {
    gaps = detectGaps(slots, bookings, today, tomorrow);
  } catch {
    gaps = [];
  }

  let week: WeekView | null = null;
  try {
    week = formatWeekView(weekStart, slots, bookings, today);
  } catch {
    week = null;
  }

  return { analysis, capacity, gaps, week };
}
