import { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import {
  AnalyzeCheckInputSchema,
  DecideInputSchema,
  type AnalyzeCheckInput,
  type CheckRecord,
  type DecideInput,
} from '@contract-checker/shared';
import { loadRecords, loadStandards, saveRecords } from '../lib/store.js';
import { analyzeContract } from '../services/contract-analyzer.js';
import { validateRequest } from '../middleware/error-handler.js';

export const checksRouter = Router();

checksRouter.get('/', (_req: Request, res: Response) => {
  res.json({ data: loadRecords() });
});

checksRouter.post('/analyze', validateRequest(AnalyzeCheckInputSchema), (req: Request, res: Response) => {
  const input = req.body as AnalyzeCheckInput;
  const clientName = input.clientName ?? '';
  const analysis = analyzeContract(
    { title: input.title, clientName, sourceText: input.sourceText },
    loadStandards(),
  );
  const now = new Date().toISOString();
  const record: CheckRecord = {
    id: randomUUID(),
    title: input.title,
    clientName,
    sourceText: input.sourceText,
    terms: analysis.terms,
    missingKeys: analysis.missingKeys,
    mismatches: analysis.mismatches,
    questions: analysis.questions,
    status: 'checking',
    decisionNote: '',
    createdAt: now,
    updatedAt: now,
  };
  const records = loadRecords();
  records.unshift(record);
  saveRecords(records);
  res.status(201).json({ data: record });
});

function findRecord(id: string): { records: CheckRecord[]; index: number } {
  const records = loadRecords();
  return { records, index: records.findIndex((r) => r.id === id) };
}

checksRouter.get('/:id', (req: Request, res: Response) => {
  const { records, index } = findRecord(req.params.id);
  if (index < 0) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Record not found' } });
    return;
  }
  res.json({ data: records[index] });
});

checksRouter.post('/:id/decide', validateRequest(DecideInputSchema), (req: Request, res: Response) => {
  const { records, index } = findRecord(req.params.id);
  if (index < 0) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Record not found' } });
    return;
  }
  const input = req.body as DecideInput;
  records[index] = {
    ...records[index],
    status: 'decided',
    decisionNote: input.note ?? '',
    updatedAt: new Date().toISOString(),
  };
  saveRecords(records);
  res.json({ data: records[index] });
});

checksRouter.post('/:id/recheck', (req: Request, res: Response) => {
  const { records, index } = findRecord(req.params.id);
  if (index < 0) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Record not found' } });
    return;
  }
  const current = records[index];
  const analysis = analyzeContract(
    { title: current.title, clientName: current.clientName, sourceText: current.sourceText },
    loadStandards(),
  );
  records[index] = {
    ...current,
    terms: analysis.terms,
    missingKeys: analysis.missingKeys,
    mismatches: analysis.mismatches,
    questions: analysis.questions,
    updatedAt: new Date().toISOString(),
  };
  saveRecords(records);
  res.json({ data: records[index] });
});

checksRouter.delete('/:id', (req: Request, res: Response) => {
  const { records, index } = findRecord(req.params.id);
  if (index < 0) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Record not found' } });
    return;
  }
  records.splice(index, 1);
  saveRecords(records);
  res.json({ data: { deleted: true } });
});
