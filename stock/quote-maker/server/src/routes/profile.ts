import { Router, type Request, type Response } from 'express';
import {
  UpdateBusinessProfileSchema, type BusinessProfile, type UpdateBusinessProfileInput,
} from '@quote-maker/shared';
import { loadProfile, saveProfile } from '../lib/store.js';
import { validateRequest } from '../middleware/error-handler.js';

export const profileRouter = Router();

// The business profile is the single customization point of this product:
// every per-customer value (name, registration number, bank account,
// default valid days, terms note) is read and written here only.
profileRouter.get('/', (_req: Request, res: Response) => {
  res.json({ data: loadProfile() });
});

profileRouter.put('/', validateRequest(UpdateBusinessProfileSchema), (req: Request, res: Response) => {
  const profile = req.body as UpdateBusinessProfileInput as BusinessProfile;
  saveProfile(profile);
  res.json({ data: profile });
});
