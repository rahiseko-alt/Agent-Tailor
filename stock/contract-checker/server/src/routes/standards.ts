import { Router, type Request, type Response } from 'express';
import { StandardTermsSchema, type StandardTerms } from '@contract-checker/shared';
import { loadStandards, saveStandards } from '../lib/store.js';
import { validateRequest } from '../middleware/error-handler.js';

export const standardsRouter = Router();

standardsRouter.get('/', (_req: Request, res: Response) => {
  res.json({ data: loadStandards() });
});

standardsRouter.put('/', validateRequest(StandardTermsSchema), (req: Request, res: Response) => {
  const standards = req.body as StandardTerms;
  saveStandards(standards);
  res.json({ data: standards });
});
