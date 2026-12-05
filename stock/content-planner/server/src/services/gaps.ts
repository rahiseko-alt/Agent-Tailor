import type { Gap, Store } from "@content-planner/shared";
import { buildMonthCalendar, findIdleWeeks } from "./calendar.js";

// 不足と止まりを検出する。要確認として画面に出す。
export function detectGaps(store: Store, today: string): Gap[] {
  const gaps: Gap[] = [];
  const { profile, achievements, knowhows, voices, drafts } = store;

  if (!profile.businessName) {
    gaps.push({ code: "PROFILE_NO_NAME", message: "プロフィールに屋号が入っていません（要確認）" });
  }
  if (profile.services.length === 0) {
    gaps.push({
      code: "PROFILE_NO_SERVICES",
      message: "プロフィールにサービス内容が登録されていません（要確認）",
    });
  }
  if (achievements.length === 0) {
    gaps.push({ code: "NO_ACHIEVEMENTS", message: "実績メモがまだありません（要確認）" });
  }
  if (knowhows.length === 0) {
    gaps.push({ code: "NO_KNOWHOWS", message: "ノウハウメモがまだありません（要確認）" });
  }
  if (voices.length === 0) {
    gaps.push({ code: "NO_VOICES", message: "お客様の声がまだありません（要確認）" });
  }

  const [y, m] = today.split("-").map(Number);
  const idle = findIdleWeeks(buildMonthCalendar(y, m, drafts));
  for (const w of idle) {
    gaps.push({
      code: "IDLE_WEEK",
      message: `${w.start} の週は下書きが入っていません。発信が止まっています（要確認）`,
    });
  }

  for (const d of drafts) {
    if (d.status === "draft" && d.scheduledDate < today) {
      gaps.push({
        code: "OVERDUE_DRAFT",
        message: `${d.scheduledDate} の下書き「${d.title}」が未使用のまま過ぎています（要確認）`,
      });
    }
  }
  return gaps;
}
