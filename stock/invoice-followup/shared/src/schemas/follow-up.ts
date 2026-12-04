import { z } from 'zod';

export const FollowUpStageSchema = z.enum(['BEFORE_3', 'DUE_TODAY', 'OVERDUE_7', 'OVERDUE_14']);
export type FollowUpStage = z.infer<typeof FollowUpStageSchema>;

export const FollowUpFormatSchema = z.enum(['email', 'line']);
export type FollowUpFormat = z.infer<typeof FollowUpFormatSchema>;

export const FollowUpSchema = z.object({
  stage: FollowUpStageSchema,
  format: FollowUpFormatSchema,
  subject: z.string().optional(),
  body: z.string(),
});
export type FollowUp = z.infer<typeof FollowUpSchema>;

// One recorded email send, kept on the invoice as its send history.
export const SendHistoryEntrySchema = z.object({
  id: z.string(),
  sentAt: z.string(),
  stage: FollowUpStageSchema,
  format: z.literal('email'),
  to: z.string(),
  subject: z.string(),
  messageId: z.string().optional(),
  previewUrl: z.string().optional(),
});
export type SendHistoryEntry = z.infer<typeof SendHistoryEntrySchema>;

// Send request. Only email can actually be sent; the LINE format stays
// copy-only because there is no official-account integration.
export const SendFollowUpSchema = z.object({
  format: z.literal('email').default('email'),
  stage: FollowUpStageSchema.optional(),
});
export type SendFollowUpInput = z.infer<typeof SendFollowUpSchema>;
