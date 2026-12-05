import { describe, expect, it } from 'vitest';
import type { SmtpSettings } from '@invoice-tailor/shared';
import { isEmailAddress, isSmtpConfigured } from './mail-sender.js';

const fullSettings: SmtpSettings = {
  host: 'smtp.example.com',
  port: 587,
  user: 'user@example.com',
  password: 'secret',
  fromName: '差出人',
  fromAddress: 'user@example.com',
};

describe('isEmailAddress', () => {
  it('accepts a plain email address', () => {
    expect(isEmailAddress('keiri@example.com')).toBe(true);
  });

  it('rejects a phone number and an empty value', () => {
    expect(isEmailAddress('03-1234-5678')).toBe(false);
    expect(isEmailAddress('')).toBe(false);
    expect(isEmailAddress(undefined)).toBe(false);
  });
});

describe('isSmtpConfigured', () => {
  it('is true when every field is present', () => {
    expect(isSmtpConfigured(fullSettings)).toBe(true);
  });

  it('is false for null or a missing password', () => {
    expect(isSmtpConfigured(null)).toBe(false);
    expect(isSmtpConfigured({ ...fullSettings, password: '' })).toBe(false);
  });
});
