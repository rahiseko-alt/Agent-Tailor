import { Router } from 'express';
import { convertRequestSchema, type ConvertRequest } from '@format-converter/shared';
import { loadRules } from '../lib/store.js';
import { validateRequest } from '../middleware/error-handler.js';
import { convert, ConvertError } from '../services/converter.js';

export const convertRouter = Router();

convertRouter.post('/', validateRequest(convertRequestSchema), (req, res) => {
  const { ruleId, csvText } = req.body as ConvertRequest;
  const rule = loadRules().find((r) => r.id === ruleId);
  if (!rule) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ルールが見つかりませんでした' } });
    return;
  }
  try {
    res.json({ data: convert(rule, csvText) });
  } catch (err) {
    if (err instanceof ConvertError) {
      // A whole-conversion problem the user can fix (e.g. a missing column).
      res.status(400).json({ error: { code: 'CONVERT_ERROR', message: err.message } });
      return;
    }
    throw err;
  }
});
