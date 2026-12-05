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

// One recorded email send, kept on the invoice as its send history. An entry
// starts with status 'sending' (written before the mail goes out, as the
// duplicate-send lock) and is replaced by 'sent' once the send completes.
// Entries saved before this field existed have no status and count as sent.
export const SendHistoryEntrySchema = z.object({
  id: z.string(),
  sentAt: z.string(),
  stage: FollowUpStageSchema,
  format: z.literal('email'),
  to: z.string(),
  subject: z.string(),
  status: z.enum(['sending', 'sent']).optional(),
  messageId: z.string().optional(),
  previewUrl: z.string().optional(),
});
export type SendHistoryEntry = z.infer<typeof SendHistoryEntrySchema>;

// Send request. Only email can actually be sent; the LINE format stays
// copy-only because there is no official-account integration. A repeat send
// of the same stage to the same address is refused unless resend is set.
export const SendFollowUpSchema = z.object({
  format: z.literal('email').default('email'),
  stage: FollowUpStageSchema.optional(),
  resend: z.boolean().optional(),
});
export type SendFollowUpInput = z.infer<typeof SendFollowUpSchema>;
