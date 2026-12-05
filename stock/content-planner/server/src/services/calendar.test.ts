import { describe, expect, it } from "vitest";
import type { Draft } from "@content-planner/shared";
import { buildMonthCalendar, findIdleWeeks } from "./calendar.js";

function draft(date: string): Draft {
  return {
    id: `d-${date}`,
    templateType: "announce",
    channel: "sns",
    title: "題",
    body: "本文",
    scheduledDate: date,
    status: "draft",
    usedAt: null,
    reaction: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("投稿カレンダーと止まっている週の検出", () => {
  it("下書きが無い月は、月の全週が止まっている", () => {
    const weeks = buildMonthCalendar(2026, 12, []);
    expect(weeks.length).toBeGreaterThanOrEqual(4);
    expect(findIdleWeeks(weeks).length).toBe(weeks.length);
  });

  it("下書きのある週は止まっていない", () => {
    const weeks = buildMonthCalendar(2026, 12, [draft("2026-12-02")]);
    const idle = findIdleWeeks(weeks);
    expect(idle.length).toBe(weeks.length - 1);
    expect(idle.some((w) => w.days.some((d) => d.date === "2026-12-02"))).toBe(false);
  });

  it("週は月曜始まりで7日そろう", () => {
    const weeks = buildMonthCalendar(2026, 12, []);
    for (const w of weeks) {
      expect(w.days.length).toBe(7);
      expect(w.start).toBe(w.days[0].date);
      expect(w.end).toBe(w.days[6].date);
    }
    // 2026-12-01 は火曜日なので、最初の週は 2026-11-30（月曜）から
    expect(weeks[0].start).toBe("2026-11-30");
  });

  it("月の日がすべてどこかの週に入る", () => {
    const weeks = buildMonthCalendar(2026, 12, []);
    const inMonth = weeks.flatMap((w) => w.days).filter((d) => d.inMonth);
    expect(inMonth.length).toBe(31);
    expect(inMonth[0].date).toBe("2026-12-01");
    expect(inMonth[30].date).toBe("2026-12-31");
  });
});
