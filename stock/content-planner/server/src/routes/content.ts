import { Router } from "express";
import {
  achievementNoteInputSchema,
  draftPatchSchema,
  generateDraftInputSchema,
  knowhowNoteInputSchema,
  profileSchema,
  voiceNoteInputSchema,
} from "@content-planner/shared";
import { loadStore, newId, saveStore } from "../lib/store.js";
import { validateBody } from "../middleware/validate-request.js";
import {
  buildMonthCalendar,
  detectGaps,
  generateDraft,
  todayKey,
} from "../services/pipeline.js";

export const contentRouter = Router();

// 非同期ハンドラのエラーをエラーハンドラへ渡すためのラッパー
type AsyncHandler = (
  req: import("express").Request,
  res: import("express").Response,
) => Promise<unknown>;
const h =
  (fn: AsyncHandler) =>
  (req: import("express").Request, res: import("express").Response, next: import("express").NextFunction) => {
    void fn(req, res).catch(next);
  };

function fail(res: import("express").Response, status: number, code: string, message: string) {
  res.status(status).json({ error: { code, message, details: null } });
}

contentRouter.get("/state", h(async (_req, res) => {
  const store = await loadStore();
  const today = todayKey();
  const [y, m] = today.split("-").map(Number);
  res.json({
    data: {
      profile: store.profile,
      achievements: store.achievements,
      knowhows: store.knowhows,
      voices: store.voices,
      drafts: store.drafts,
      gaps: detectGaps(store, today),
      calendar: buildMonthCalendar(y, m, store.drafts),
      month: `${y}-${`${m}`.padStart(2, "0")}`,
      today,
    },
  });
}));

contentRouter.put("/profile", validateBody(profileSchema), h(async (req, res) => {
  const store = await loadStore();
  store.profile = req.body;
  await saveStore(store);
  res.json({ data: store.profile });
}));

// 実績メモ
contentRouter.post("/achievements", validateBody(achievementNoteInputSchema), h(async (req, res) => {
  const store = await loadStore();
  const note = { id: newId("ach"), ...req.body };
  store.achievements.push(note);
  await saveStore(store);
  res.status(201).json({ data: note });
}));

contentRouter.delete("/achievements/:id", h(async (req, res) => {
  const store = await loadStore();
  const before = store.achievements.length;
  store.achievements = store.achievements.filter((a) => a.id !== req.params.id);
  if (store.achievements.length === before) return fail(res, 404, "NOT_FOUND", "実績メモが見つかりません");
  await saveStore(store);
  res.json({ data: { deleted: true } });
}));

// ノウハウメモ
contentRouter.post("/knowhows", validateBody(knowhowNoteInputSchema), h(async (req, res) => {
  const store = await loadStore();
  const note = { id: newId("kno"), ...req.body };
  store.knowhows.push(note);
  await saveStore(store);
  res.status(201).json({ data: note });
}));

contentRouter.delete("/knowhows/:id", h(async (req, res) => {
  const store = await loadStore();
  const before = store.knowhows.length;
  store.knowhows = store.knowhows.filter((k) => k.id !== req.params.id);
  if (store.knowhows.length === before) return fail(res, 404, "NOT_FOUND", "ノウハウメモが見つかりません");
  await saveStore(store);
  res.json({ data: { deleted: true } });
}));

// お客様の声
contentRouter.post("/voices", validateBody(voiceNoteInputSchema), h(async (req, res) => {
  const store = await loadStore();
  const note = { id: newId("voi"), ...req.body };
  store.voices.push(note);
  await saveStore(store);
  res.status(201).json({ data: note });
}));

contentRouter.delete("/voices/:id", h(async (req, res) => {
  const store = await loadStore();
  const before = store.voices.length;
  store.voices = store.voices.filter((v) => v.id !== req.params.id);
  if (store.voices.length === before) return fail(res, 404, "NOT_FOUND", "お客様の声が見つかりません");
  await saveStore(store);
  res.json({ data: { deleted: true } });
}));

// 下書き生成（型と登録内容の組み立て。投稿・送信はしない）
contentRouter.post("/drafts/generate", validateBody(generateDraftInputSchema), h(async (req, res) => {
  const store = await loadStore();
  const result = generateDraft(store, req.body, new Date());
  if (!result.draft) {
    res.status(422).json({
      error: {
        code: "GAPS_FOUND",
        message: "材料が足りないため、下書きを作れませんでした",
        details: result.gaps,
      },
    });
    return;
  }
  const draft = {
    id: newId("drf"),
    createdAt: new Date().toISOString(),
    ...result.draft,
  };
  store.drafts.push(draft);
  await saveStore(store);
  res.status(201).json({ data: draft });
}));

contentRouter.patch("/drafts/:id", validateBody(draftPatchSchema), h(async (req, res) => {
  const store = await loadStore();
  const draft = store.drafts.find((d) => d.id === req.params.id);
  if (!draft) return fail(res, 404, "NOT_FOUND", "下書きが見つかりません");
  const patch = req.body;
  if (patch.title !== undefined) draft.title = patch.title;
  if (patch.body !== undefined) draft.body = patch.body;
  if (patch.scheduledDate !== undefined) draft.scheduledDate = patch.scheduledDate;
  if (patch.status !== undefined) {
    draft.status = patch.status;
    draft.usedAt = patch.status === "used" ? new Date().toISOString() : null;
  }
  if (patch.reaction !== undefined) draft.reaction = patch.reaction;
  await saveStore(store);
  res.json({ data: draft });
}));

contentRouter.delete("/drafts/:id", h(async (req, res) => {
  const store = await loadStore();
  const before = store.drafts.length;
  store.drafts = store.drafts.filter((d) => d.id !== req.params.id);
  if (store.drafts.length === before) return fail(res, 404, "NOT_FOUND", "下書きが見つかりません");
  await saveStore(store);
  res.json({ data: { deleted: true } });
}));

contentRouter.get("/calendar", h(async (req, res) => {
  const store = await loadStore();
  const monthParam = typeof req.query.month === "string" ? req.query.month : todayKey().slice(0, 7);
  const [y, m] = monthParam.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return fail(res, 400, "VALIDATION_ERROR", "month は YYYY-MM 形式にしてください");
  res.json({ data: { month: monthParam, weeks: buildMonthCalendar(y, m, store.drafts) } });
}));
