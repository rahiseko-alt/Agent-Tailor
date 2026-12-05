import { z } from 'zod';
import { SendHistoryEntrySchema } from './follow-up.js';

export const TaxRateSchema = z.union([z.literal(10), z.literal(8)]);
export type TaxRate = z.infer<typeof TaxRateSchema>;

export const InvoiceLineSchema = z.object({
  description: z.string().min(1).max(200),
  quantity: z.number().positive(),
  unitPrice: z.number().int().nonnegative(),
  taxRate: TaxRateSchema,
});
export type InvoiceLine = z.infer<typeof InvoiceLineSchema>;

export const PaymentSchema = z.object({
  id: z.string(),
  amount: z.number().int().positive(),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().max(500).optional(),
});
export type Payment = z.infer<typeof PaymentSchema>;

export const CreatePaymentSchema = z.object({
  amount: z.number().int().positive(),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().max(500).optional(),
});
export type CreatePaymentInput = z.infer<typeof CreatePaymentSchema>;

export const InvoiceSchema = z.object({
  id: z.string(),
  clientName: z.string().min(1).max(200),
  clientContact: z.string().max(200).optional(),
  issuerName: z.string().min(1).max(200),
  issuerRegistrationNumber: z.string().max(50).optional(),
  bankAccount: z.string().max(500).optional(),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sentAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  lines: z.array(InvoiceLineSchema),
  payments: z.array(PaymentSchema).default([]),
  sendHistory: z.array(SendHistoryEntrySchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Invoice = z.infer<typeof InvoiceSchema>;

export const CreateInvoiceSchema = InvoiceSchema.omit({
  id: true, payments: true, sendHistory: true, createdAt: true, updatedAt: true,
}).extend({ lines: z.array(InvoiceLineSchema).default([]) });
export type CreateInvoiceInput = z.infer<typeof CreateInvoiceSchema>;

export const UpdateInvoiceSchema = CreateInvoiceSchema.partial();
export type UpdateInvoiceInput = z.infer<typeof UpdateInvoiceSchema>;

export const InvoiceStatusSchema = z.enum(['UNSENT', 'SENT', 'DUE_TODAY', 'OVERDUE', 'PAID', 'PARTIAL']);
export type InvoiceStatus = z.infer<typeof InvoiceStatusSchema>;
