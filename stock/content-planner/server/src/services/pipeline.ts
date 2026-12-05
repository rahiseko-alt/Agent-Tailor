import type {
  Draft,
  Gap,
  GenerateDraftInput,
  Store,
} from "@content-planner/shared";
import {
  buildAchievementDraft,
  buildAnnounceDraft,
  buildKnowhowDraft,
  buildVoiceDraft,
  formatForChannel,
  type BuiltDraft,
} from "./draft-builder.js";

// 下書き生成のパイプライン: analyze → retrieve → gaps → synthesize → format
// 途中で材料が足りなければ、作らずに要確認（gap）を返す（graceful degradation）。

export interface PipelineResult {
  draft: Omit<Draft, "id" | "createdAt"> | null;
  gaps: Gap[];
}

export function generateDraft(store: Store, input: GenerateDraftInput, now: Date): PipelineResult {
  // analyze: 入力の形を確かめる
  const gaps: Gap[] = [];
  if (input.templateType === "announce" && !input.announceTitle) {
    gaps.push({ code: "ANNOUNCE_NO_TITLE", message: "告知のタイトルが入っていません（要確認）" });
  }
  if (input.templateType !== "announce" && !input.sourceId) {
    gaps.push({ code: "SOURCE_REQUIRED", message: "元になるメモを選んでください（要確認）" });
  }
  if (gaps.length > 0) return { draft: null, gaps };

  // retrieve: 材料を取り出す
  const { profile } = store;
  let built: BuiltDraft | null = null;
  if (input.templateType === "achievement") {
    const note = store.achievements.find((a) => a.id === input.sourceId);
    if (!note) gaps.push({ code: "SOURCE_NOT_FOUND", message: "実績メモが見つかりません（要確認）" });
    else built = buildAchievementDraft(profile, note);
  } else if (input.templateType === "knowhow") {
    const note = store.knowhows.find((k) => k.id === input.sourceId);
    if (!note) gaps.push({ code: "SOURCE_NOT_FOUND", message: "ノウハウメモが見つかりません（要確認）" });
    else built = buildKnowhowDraft(profile, note);
  } else if (input.templateType === "voice") {
    const note = store.voices.find((v) => v.id === input.sourceId);
    if (!note) gaps.push({ code: "SOURCE_NOT_FOUND", message: "お客様の声が見つかりません（要確認）" });
    else built = buildVoiceDraft(profile, note);
  } else {
    built = buildAnnounceDraft(profile, {
      title: input.announceTitle ?? "",
      date: input.announceDate,
      detail: input.announceDetail,
    });
  }

  // gaps: 材料が無ければここで止める
  if (!built) return { draft: null, gaps };

  // synthesize → format: 組み立てた文を媒体の形に整える
  const formatted = formatForChannel(profile, built, input.channel);
  return {
    draft: {
      templateType: input.templateType,
      channel: input.channel,
      title: formatted.title,
      body: formatted.body,
      scheduledDate: input.scheduledDate,
      status: "draft",
      usedAt: null,
      reaction: null,
    },
    gaps: [],
  };
}

export { detectGaps } from "./gaps.js";
export { buildMonthCalendar, findIdleWeeks, todayKey } from "./calendar.js";
