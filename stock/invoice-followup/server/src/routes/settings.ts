import { Router, type Request, type Response } from 'express';
import {
  UpdateSmtpSettingsSchema,
  type SmtpSettings,
  type SmtpSettingsStatus,
  type UpdateSmtpSettingsInput,
} from '@invoice-tailor/shared';
import { loadSettings, saveSettings } from '../lib/store.js';
import { validateRequest } from '../middleware/error-handler.js';

export const settingsRouter = Router();

// The password value is never returned: only whether one is saved.
function toStatus(settings: SmtpSettings | null): SmtpSettingsStatus {
  if (!settings) return { configured: false, hasPassword: false };
  return {
    configured: true,
    host: settings.host,
    port: settings.port,
    user: settings.user,
    fromName: settings.fromName,
    fromAddress: settings.fromAddress,
    hasPassword: Boolean(settings.password),
  };
}

settingsRouter.get('/smtp', (_req: Request, res: Response) => {
  res.json({ data: toStatus(loadSettings()) });
});

settingsRouter.put('/smtp', validateRequest(UpdateSmtpSettingsSchema), (req: Request, res: Response) => {
  const body = req.body as UpdateSmtpSettingsInput;
  const existing = loadSettings();
  const password = body.password && body.password.length > 0 ? body.password : existing?.password;
  if (!password) {
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'パスワードが未設定です。パスワードを入力してください' },
    });
    return;
  }
  const settings: SmtpSettings = {
    host: body.host, port: body.port, user: body.user, password,
    fromName: body.fromName, fromAddress: body.fromAddress,
  };
  saveSettings(settings);
  res.json({ data: toStatus(settings) });
});
