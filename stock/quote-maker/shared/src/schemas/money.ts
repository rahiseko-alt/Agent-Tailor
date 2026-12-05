import { z } from 'zod';

export const MoneyBreakdownSchema = z.object({
  byRate: z.array(z.object({
    taxRate: z.union([z.literal(10), z.literal(8)]),
    subtotal: z.number().int(),
    tax: z.number().int(),
  })),
  subtotal: z.number().int(),
  taxTotal: z.number().int(),
  total: z.number().int(),
});
export type MoneyBreakdown = z.infer<typeof MoneyBreakdownSchema>;

export const GapCodeSchema = z.enum([
  'NO_ISSUER_NAME', 'NO_REGISTRATION_NUMBER', 'NO_BANK_ACCOUNT',
  'NO_VALID_UNTIL', 'NO_LINES', 'NO_CLIENT_CONTACT',
]);
export type GapCode = z.infer<typeof GapCodeSchema>;

export const GapSchema = z.object({ code: GapCodeSchema, message: z.string() });
export type Gap = z.infer<typeof GapSchema>;
