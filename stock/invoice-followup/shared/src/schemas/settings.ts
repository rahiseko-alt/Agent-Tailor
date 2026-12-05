import { z } from 'zod';

// SMTP settings as used inside the server. The non-password fields are kept
// in the store; the password is kept separately in server/data/mail-secret.json
// and is never returned to the dashboard (see SmtpSettingsStatusSchema).
export const SmtpSettingsSchema = z.object({
  host: z.string().min(1).max(200),
  port: z.number().int().min(1).max(65535),
  user: z.string().min(1).max(200),
  password: z.string().min(1).max(500),
  fromName: z.string().min(1).max(200),
  fromAddress: z.string().email().max(200),
});
export type SmtpSettings = z.infer<typeof SmtpSettingsSchema>;

// Update payload from the dashboard. An empty or missing password means
// "keep the saved password", so the saved password never has to be re-sent.
export const UpdateSmtpSettingsSchema = SmtpSettingsSchema.extend({
  password: z.string().max(500).optional(),
});
export type UpdateSmtpSettingsInput = z.infer<typeof UpdateSmtpSettingsSchema>;

// Public view of the settings: everything except the password value itself.
export const SmtpSettingsStatusSchema = z.object({
  configured: z.boolean(),
  host: z.string().optional(),
  port: z.number().optional(),
  user: z.string().optional(),
  fromName: z.string().optional(),
  fromAddress: z.string().optional(),
  hasPassword: z.boolean(),
});
export type SmtpSettingsStatus = z.infer<typeof SmtpSettingsStatusSchema>;
