import { Router } from 'express';
import { settingsSchema } from '@pdf-ledger/shared';
import { loadSettings, saveSettings } from '../lib/store.js';
import { validateRequest } from '../middleware/error-handler.js';

export const settingsRouter = Router();

settingsRouter.get('/', (_req, res) => {
  res.json({ data: loadSettings() });
});

settingsRouter.put('/', validateRequest(settingsSchema), (req, res) => {
  saveSettings(req.body);
  res.json({ data: loadSettings() });
});
