import { Router } from 'express';
import { UpdateSettingsSchema } from '@schedule-tailor/shared';
import { loadStore, saveStore } from '../lib/store.js';
import { validateRequest } from '../middleware/validate-request.js';

export const settingsRouter = Router();

settingsRouter.get('/', async (_req, res, next) => {
  try {
    const store = await loadStore();
    res.json({ data: store.settings });
  } catch (err) { next(err); }
});

settingsRouter.put('/', validateRequest(UpdateSettingsSchema), async (req, res, next) => {
  try {
    const store = await loadStore();
    store.settings = { ...store.settings, ...req.body, updatedAt: new Date().toISOString() };
    await saveStore(store);
    res.json({ data: store.settings });
  } catch (err) { next(err); }
});
