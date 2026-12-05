import { Router } from 'express';
import { loadSamples } from '../lib/store.js';

export const samplesRouter = Router();

samplesRouter.get('/', (_req, res) => {
  res.json({ data: loadSamples().map(({ id, name }) => ({ id, name })) });
});

samplesRouter.get('/:id', (req, res) => {
  const sample = loadSamples().find((s) => s.id === req.params.id);
  if (!sample) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: '見本が見つかりませんでした' } });
    return;
  }
  res.json({ data: sample });
});
