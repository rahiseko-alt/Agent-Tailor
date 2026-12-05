import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { ruleInputSchema, type Rule, type RuleInput } from '@format-converter/shared';
import { loadRules, saveRules } from '../lib/store.js';
import { validateRequest } from '../middleware/error-handler.js';

export const rulesRouter = Router();

rulesRouter.get('/', (_req, res) => {
  res.json({ data: loadRules() });
});

rulesRouter.get('/:id', (req, res) => {
  const rule = loadRules().find((r) => r.id === req.params.id);
  if (!rule) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ルールが見つかりませんでした' } });
    return;
  }
  res.json({ data: rule });
});

rulesRouter.post('/', validateRequest(ruleInputSchema), (req, res) => {
  const input = req.body as RuleInput;
  const now = new Date().toISOString();
  const rule: Rule = { ...input, id: randomUUID(), createdAt: now, updatedAt: now };
  const rules = loadRules();
  rules.push(rule);
  saveRules(rules);
  res.status(201).json({ data: rule });
});

rulesRouter.put('/:id', validateRequest(ruleInputSchema), (req, res) => {
  const input = req.body as RuleInput;
  const rules = loadRules();
  const index = rules.findIndex((r) => r.id === req.params.id);
  if (index < 0) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ルールが見つかりませんでした' } });
    return;
  }
  const updated: Rule = { ...rules[index], ...input, updatedAt: new Date().toISOString() };
  rules[index] = updated;
  saveRules(rules);
  res.json({ data: updated });
});

rulesRouter.delete('/:id', (req, res) => {
  const rules = loadRules();
  const next = rules.filter((r) => r.id !== req.params.id);
  if (next.length === rules.length) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ルールが見つかりませんでした' } });
    return;
  }
  saveRules(next);
  res.json({ data: { deleted: true } });
});
