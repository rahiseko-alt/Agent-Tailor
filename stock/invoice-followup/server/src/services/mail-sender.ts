import nodemailer from 'nodemailer';
import type { SmtpSettings } from '@invoice-tailor/shared';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmailAddress(value: string | undefined): boolean {
  return typeof value === 'string' && EMAIL_PATTERN.test(value.trim());
}

// SMTP settings count as configured only when every field needed for a send
// is present. The send route uses this to stop with SMTP_NOT_CONFIGURED.
export function isSmtpConfigured(settings: SmtpSettings | null): settings is SmtpSettings {
  return Boolean(
    settings && settings.host && settings.port && settings.user
    && settings.password && settings.fromAddress,
  );
}

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
}

export interface SentMail {
  messageId: string;
  previewUrl?: string;
}

export async function sendMail(settings: SmtpSettings, mail: OutgoingMail): Promise<SentMail> {
  const transporter = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.port === 465,
    auth: { user: settings.user, pass: settings.password },
  });
  const info = await transporter.sendMail({
    from: { name: settings.fromName, address: settings.fromAddress },
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
  });
  const preview = nodemailer.getTestMessageUrl(info);
  return { messageId: info.messageId, ...(preview ? { previewUrl: preview } : {}) };
}
