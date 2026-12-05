import { z } from "zod";

export const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "日付は YYYY-MM-DD 形式にしてください");

export const toneSchema = z.enum(["polite", "friendly", "casual"]);
export type Tone = z.infer<typeof toneSchema>;

export const serviceSchema = z.object({
  name: z.string().min(1, "サービス名を入れてください"),
  description: z.string().default(""),
});
export type Service = z.infer<typeof serviceSchema>;

// 顧客に合わせて変える所は、このプロフィール1か所にまとめる。
export const profileSchema = z.object({
  businessName: z.string().default(""),
  ownerName: z.string().default(""),
  services: z.array(serviceSchema).default([]),
  tone: toneSchema.default("polite"),
  signature: z.string().default(""),
  hashtags: z.array(z.string()).default([]),
});
export type Profile = z.infer<typeof profileSchema>;

export const achievementNoteSchema = z.object({
  id: z.string(),
  title: z.string().min(1),
  detail: z.string().default(""),
  serviceName: z.string().default(""),
  noteDate: dateString,
});
export type AchievementNote = z.infer<typeof achievementNoteSchema>;

export const achievementNoteInputSchema = achievementNoteSchema.omit({ id: true });
export type AchievementNoteInput = z.infer<typeof achievementNoteInputSchema>;

export const knowhowNoteSchema = z.object({
  id: z.string(),
  topic: z.string().min(1),
  points: z.string().min(1),
});
export type KnowhowNote = z.infer<typeof knowhowNoteSchema>;

export const knowhowNoteInputSchema = knowhowNoteSchema.omit({ id: true });
export type KnowhowNoteInput = z.infer<typeof knowhowNoteInputSchema>;

export const voiceNoteSchema = z.object({
  id: z.string(),
  customerLabel: z.string().min(1),
  comment: z.string().min(1),
  serviceName: z.string().default(""),
});
export type VoiceNote = z.infer<typeof voiceNoteSchema>;

export const voiceNoteInputSchema = voiceNoteSchema.omit({ id: true });
export type VoiceNoteInput = z.infer<typeof voiceNoteInputSchema>;

export const templateTypeSchema = z.enum(["achievement", "knowhow", "voice", "announce"]);
export type TemplateType = z.infer<typeof templateTypeSchema>;

export const channelSchema = z.enum(["sns", "blog"]);
export type Channel = z.infer<typeof channelSchema>;

export const reactionMemoSchema = z.object({
  likes: z.number().int().min(0).default(0),
  comments: z.number().int().min(0).default(0),
  memo: z.string().default(""),
});
export type ReactionMemo = z.infer<typeof reactionMemoSchema>;

export const draftSchema = z.object({
  id: z.string(),
  templateType: templateTypeSchema,
  channel: channelSchema,
  title: z.string(),
  body: z.string(),
  scheduledDate: dateString,
  status: z.enum(["draft", "used"]),
  usedAt: z.string().nullable().default(null),
  reaction: reactionMemoSchema.nullable().default(null),
  createdAt: z.string(),
});
export type Draft = z.infer<typeof draftSchema>;

export const generateDraftInputSchema = z.object({
  templateType: templateTypeSchema,
  channel: channelSchema.default("sns"),
  scheduledDate: dateString,
  sourceId: z.string().optional(),
  announceTitle: z.string().optional(),
  announceDate: dateString.optional(),
  announceDetail: z.string().optional(),
});
export type GenerateDraftInput = z.infer<typeof generateDraftInputSchema>;

export const draftPatchSchema = z.object({
  title: z.string().min(1).optional(),
  body: z.string().optional(),
  scheduledDate: dateString.optional(),
  status: z.enum(["draft", "used"]).optional(),
  reaction: reactionMemoSchema.nullable().optional(),
});
export type DraftPatch = z.infer<typeof draftPatchSchema>;

export const storeSchema = z.object({
  profile: profileSchema,
  achievements: z.array(achievementNoteSchema).default([]),
  knowhows: z.array(knowhowNoteSchema).default([]),
  voices: z.array(voiceNoteSchema).default([]),
  drafts: z.array(draftSchema).default([]),
});
export type Store = z.infer<typeof storeSchema>;

export const gapSchema = z.object({
  code: z.string(),
  message: z.string(),
});
export type Gap = z.infer<typeof gapSchema>;
