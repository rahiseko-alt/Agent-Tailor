import { z } from 'zod';

export const TaxRateSchema = z.union([z.literal(10), z.literal(8)]);
export type TaxRate = z.infer<typeof TaxRateSchema>;

export const QuoteLineSchema = z.object({
  description: z.string().min(1).max(200),
  quantity: z.number().positive(),
  unitPrice: z.number().int().nonnegative(),
  taxRate: TaxRateSchema,
});
export type QuoteLine = z.infer<typeof QuoteLineSchema>;

// Status stored on the quote itself. EXPIRED is never stored: it is derived
// from validUntil by the analyzer (see server/services/intelligence/quote-analyzer).
export const StoredQuoteStatusSchema = z.enum(['DRAFT', 'SENT', 'ACCEPTED', 'DECLINED']);
export type StoredQuoteStatus = z.infer<typeof StoredQuoteStatusSchema>;

export const QuoteStatusSchema = z.enum(['DRAFT', 'SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED']);
export type QuoteStatus = z.infer<typeof QuoteStatusSchema>;

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const QuoteSchema = z.object({
  id: z.string(),
  clientName: z.string().min(1).max(200),
  clientContact: z.string().max(200).optional(),
  title: z.string().min(1).max(200),
  issueDate: dateString,
  validUntil: dateString.optional(),
  sentAt: dateString.nullable().optional(),
  status: StoredQuoteStatusSchema,
  lines: z.array(QuoteLineSchema),
  note: z.string().max(1000).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Quote = z.infer<typeof QuoteSchema>;

export const CreateQuoteSchema = QuoteSchema.omit({
  id: true, status: true, createdAt: true, updatedAt: true,
}).extend({
  lines: z.array(QuoteLineSchema).default([]),
  sentAt: dateString.nullable().optional(),
});
export type CreateQuoteInput = z.infer<typeof CreateQuoteSchema>;

export const UpdateQuoteSchema = CreateQuoteSchema.omit({ sentAt: true }).partial();
export type UpdateQuoteInput = z.infer<typeof UpdateQuoteSchema>;

export const RespondQuoteSchema = z.object({
  decision: z.enum(['ACCEPTED', 'DECLINED']),
});
export type RespondQuoteInput = z.infer<typeof RespondQuoteSchema>;
