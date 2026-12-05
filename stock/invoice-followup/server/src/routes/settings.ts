import { Router, type Request, type Response } from 'express';
import {
  UpdateSmtpSettingsSchema,
  type SmtpSettings,
  type SmtpSettingsStatus,
  type UpdateSmtpSettingsInput,
} from '@invoice-tailor/shared';
import { loadSettings, saveSettings, type StoredSmtpSettings } from '../lib/store.js';
import { clearMailPassword, loadMailPassword, saveMailPassword } from '../lib/mail-secret.js';
import { validateRequest } from '../middleware/error-handler.js';

export const settingsRouter = Router();

// The full settings (store fields plus the secret-file password), or null
// when either part is missing. Only server code uses this; the password
// itself is never sent to the dashboard.
export function loadFullSmtpSettings(): SmtpSettings | null {
  const stored = loadSettings();
  if (!stored) return null;
  const password = loadMailPassword();
  if (!password) return null;
  return { ...stored, password };
}

// The password value is never returned: only whether one is saved.
function toStatus(settings: StoredSmtpSettings | null): SmtpSettingsStatus {
  if (!settings) return { configured: false, hasPassword: false };
  return {
    configured: true,
    host: settings.host,
    port: settings.port,
    user: settings.user,
    fromName: settings.fromName,
    fromAddress: settings.fromAddress,
    hasPassword: loadMailPassword() !== null,
  };
}

settingsRouter.get('/smtp', (_req: Request, res: Response) => {
  res.json({ data: toStatus(loadSettings()) });
});

settingsRouter.put('/smtp', validateRequest(UpdateSmtpSettingsSchema), (req: Request, res: Response) => {
  const body = req.body as UpdateSmtpSettingsInput;
  const existing = loadSettings();
  const hasNewPassword = Boolean(body.password && body.password.length > 0);
  // When the connection target changes, the saved password belongs to the old
  // server and must not be carried over: discard it and require a fresh one.
  const connectionChanged = !existing
    || existing.host !== body.host
    || existing.port !== body.port
    || existing.user !== body.user;
  if (connectionChanged && !hasNewPassword) {
    if (existing) clearMailPassword();
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: '接続先が変更されたため、パスワードの再入力が必要です' },
    });
    return;
  }
  if (!hasNewPassword && loadMailPassword() === null) {
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'パスワードが未設定です。パスワードを入力してください' },
    });
    return;
  }
  const settings: StoredSmtpSettings = {
    host: body.host, port: body.port, user: body.user,
    fromName: body.fromName, fromAddress: body.fromAddress,
  };
  saveSettings(settings);
  if (hasNewPassword) saveMailPassword(body.password as string);
  res.json({ data: toStatus(settings) });
});
