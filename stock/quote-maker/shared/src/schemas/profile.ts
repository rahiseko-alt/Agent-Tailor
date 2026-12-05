import { z } from 'zod';

// The single place where per-customer customization lives (AGENTS.md quality rule 4).
// Everything that changes from customer to customer is in this profile:
// business name, qualified-invoice registration number, bank account,
// the default number of valid days for a new quote, and the standard terms note.
export const BusinessProfileSchema = z.object({
  businessName: z.string().min(1).max(200),
  registrationNumber: z.string().max(50).optional(),
  bankAccount: z.string().max(500).optional(),
  defaultValidDays: z.number().int().min(1).max(365),
  termsNote: z.string().max(1000).optional(),
});
export type BusinessProfile = z.infer<typeof BusinessProfileSchema>;

export const UpdateBusinessProfileSchema = BusinessProfileSchema;
export type UpdateBusinessProfileInput = z.infer<typeof UpdateBusinessProfileSchema>;
