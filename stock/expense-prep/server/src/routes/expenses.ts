import { randomUUID } from 'node:crypto';
import { mkdirSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import multer from 'multer';
import {
  CreateExpenseSchema,
  CsvImportSchema,
  UpdateExpenseSchema,
} from '@expense-tailor/shared';
import type { Expense } from '@expense-tailor/shared';
import { loadExpenses, saveExpenses, sortExpenses } from '../lib/store.js';
import { validateRequest } from '../middleware/validate-request.js';
import { analyzeExpense } from '../services/intelligence/analyze.js';
import { formatJournalCsv, formatJournalView } from '../services/intelligence/format.js';
import { detectAllGaps, detectGaps } from '../services/intelligence/gaps.js';
import { extractReceipt } from '../services/intelligence/receipt-extractor.js';
import { runOcr } from '../services/ocr-runner.js';
import { runPipeline } from '../services/intelligence/pipeline.js';
import { synthesizeJournal } from '../services/intelligence/synthesize.js';
import { computeMonthlySummary, currentMonth } from '../services/monthly-summary.js';

export const expensesRouter = Router();

function buildExpense(input: {
  amount: number;
  category?: string;
  date: string;
  description: string;
  hasReceipt: boolean;
  ocrMissingFields?: string[];
  ocrText?: string | null;
  payee: string;
  paymentMethod: 'bank' | 'cash' | 'owner';
}): Expense {
  const now = new Date().toISOString();
  const suggestion = input.category
    ? { category: input.category, matchedRule: null }
    : analyzeExpense({ description: input.description, payee: input.payee });
  return {
    amount: Math.floor(input.amount),
    category: suggestion.category as Expense['category'],
    createdAt: now,
    date: input.date,
    description: input.description,
    hasReceipt: input.hasReceipt,
    id: randomUUID(),
    matchedRule: suggestion.matchedRule,
    ocrMissingFields: input.ocrMissingFields,
    ocrText: input.ocrText ?? null,
    payee: input.payee,
    paymentMethod: input.paymentMethod,
    updatedAt: now,
  };
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) {
      cells.push(current.trim());
      current = '';
    } else current += char;
  }
  cells.push(current.trim());
  return cells.map((cell) => cell.replace(/^"|"$/g, '').replace(/""/g, '"'));
}

expensesRouter.get('/', async (_req, res, next) => {
  try {
    const expenses = await loadExpenses();
    res.json({ data: sortExpenses(expenses) });
  } catch (err) { next(err); }
});

expensesRouter.get('/summary/monthly', async (req, res, next) => {
  try {
    const month = typeof req.query.month === 'string' && req.query.month ? req.query.month : currentMonth();
    const expenses = await loadExpenses();
    res.json({ data: computeMonthlySummary(expenses, month) });
  } catch (err) { next(err); }
});

expensesRouter.get('/unclassified', async (_req, res, next) => {
  try {
    const expenses = await loadExpenses();
    res.json({ data: sortExpenses(expenses.filter((e) => e.category === '未分類')) });
  } catch (err) { next(err); }
});

expensesRouter.get('/gaps', async (_req, res, next) => {
  try {
    const expenses = await loadExpenses();
    res.json({ data: detectAllGaps(expenses) });
  } catch (err) { next(err); }
});

expensesRouter.get('/journal', async (req, res, next) => {
  try {
    const month = typeof req.query.month === 'string' && req.query.month ? req.query.month : undefined;
    const expenses = await loadExpenses();
    const target = month ? expenses.filter((e) => e.date.startsWith(month)) : expenses;
    const journal = synthesizeJournal(sortExpenses(target));
    const hasReceiptById = new Map(target.map((e) => [e.id, e.hasReceipt]));
    res.json({ data: formatJournalView(journal, hasReceiptById) });
  } catch (err) { next(err); }
});

expensesRouter.get('/export/csv', async (req, res, next) => {
  try {
    const month = typeof req.query.month === 'string' && req.query.month ? req.query.month : undefined;
    const expenses = await loadExpenses();
    const target = month ? expenses.filter((e) => e.date.startsWith(month)) : expenses;
    const journal = synthesizeJournal(sortExpenses(target));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="journal.csv"');
    res.send(`\uFEFF${formatJournalCsv(journal)}`);
  } catch (err) { next(err); }
});

expensesRouter.get('/pipeline', async (req, res, next) => {
  try {
    const month = typeof req.query.month === 'string' && req.query.month ? req.query.month : currentMonth();
    const expenses = await loadExpenses();
    res.json({ data: runPipeline(expenses, month) });
  } catch (err) { next(err); }
});

expensesRouter.post('/import-csv', validateRequest(CsvImportSchema), async (req, res, next) => {
  try {
    const lines = String(req.body.csvText).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const imported: Expense[] = [];
    const skipped: { line: number; reason: string }[] = [];
    const expenses = await loadExpenses();
    lines.forEach((line, index) => {
      const cells = parseCsvLine(line);
      if (cells.length < 4) { skipped.push({ line: index + 1, reason: '列が4つありません' }); return; }
      if (cells[0] === '日付' || cells[2] === '金額') return;
      const amount = Number(cells[2]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cells[0]) || Number.isNaN(amount)) {
        skipped.push({ line: index + 1, reason: '日付または金額が正しくありません' });
        return;
      }
      imported.push(buildExpense({
        amount,
        date: cells[0],
        description: cells[1],
        hasReceipt: false,
        payee: cells[3],
        paymentMethod: 'cash',
      }));
    });
    const all = [...expenses, ...imported];
    await saveExpenses(all);
    res.status(201).json({ data: { imported, skipped } });
  } catch (err) { next(err); }
});

const uploadDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'uploads');
const photoUpload = multer({
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('画像ファイルを選んでください'));
  },
  limits: { fileSize: 10 * 1024 * 1024 },
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        mkdirSync(uploadDir, { recursive: true });
        cb(null, uploadDir);
      } catch (err) {
        cb(err as Error, uploadDir);
      }
    },
    filename: (_req, file, cb) => {
      cb(null, `${Date.now()}-${randomUUID()}${path.extname(file.originalname) || '.jpg'}`);
    },
  }),
});

expensesRouter.post('/from-photo', photoUpload.single('photo'), async (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '領収書の写真が送られていません' } });
      return;
    }
    const imagePath = req.file.path;
    try {
      const ocrText = await runOcr(imagePath);
      const extraction = extractReceipt(ocrText);
      const today = new Date().toISOString().slice(0, 10);
      const expense = buildExpense({
        amount: extraction.amount ?? 0,
        date: extraction.date ?? today,
        description: extraction.description,
        hasReceipt: true,
        ocrMissingFields: extraction.missingFields,
        ocrText,
        payee: extraction.payee,
        paymentMethod: 'cash',
      });
      const expenses = await loadExpenses();
      expenses.push(expense);
      await saveExpenses(expenses);
      res.status(201).json({ data: { expense, extraction, gaps: detectGaps(expense) } });
    } finally {
      await fs.unlink(imagePath).catch(() => undefined);
    }
  } catch (err) { next(err); }
});

expensesRouter.post('/', validateRequest(CreateExpenseSchema), async (req, res, next) => {
  try {
    // 支払方法はフォームから送られる。未指定なら現金とする。
    const paymentMethod = ['cash', 'bank', 'owner'].includes(req.body.paymentMethod)
      ? req.body.paymentMethod
      : 'cash';
    const expense = buildExpense({ ...req.body, paymentMethod });
    const expenses = await loadExpenses();
    expenses.push(expense);
    await saveExpenses(expenses);
    res.status(201).json({ data: expense });
  } catch (err) { next(err); }
});

expensesRouter.get('/:id', async (req, res, next) => {
  try {
    const expenses = await loadExpenses();
    const found = expenses.find((e) => e.id === req.params.id);
    if (!found) { res.status(404).json({ error: { code: 'NOT_FOUND', message: '経費が見つかりませんでした' } }); return; }
    res.json({ data: found });
  } catch (err) { next(err); }
});

expensesRouter.put('/:id', validateRequest(UpdateExpenseSchema), async (req, res, next) => {
  try {
    const expenses = await loadExpenses();
    const index = expenses.findIndex((e) => e.id === req.params.id);
    if (index < 0) { res.status(404).json({ error: { code: 'NOT_FOUND', message: '経費が見つかりませんでした' } }); return; }
    const current = expenses[index] as Expense;
    const merged = { ...current, ...req.body, updatedAt: new Date().toISOString() };
    if (req.body.description !== undefined || req.body.payee !== undefined || req.body.category === undefined) {
      if (!req.body.category) {
        const suggestion = analyzeExpense({ description: merged.description, payee: merged.payee });
        merged.category = suggestion.category as Expense['category'];
        merged.matchedRule = suggestion.matchedRule;
      }
    }
    if (typeof merged.amount === 'number') merged.amount = Math.floor(merged.amount);
    expenses[index] = merged;
    await saveExpenses(expenses);
    res.json({ data: merged });
  } catch (err) { next(err); }
});

expensesRouter.delete('/:id', async (req, res, next) => {
  try {
    const expenses = await loadExpenses();
    const found = expenses.some((e) => e.id === req.params.id);
    if (!found) { res.status(404).json({ error: { code: 'NOT_FOUND', message: '経費が見つかりませんでした' } }); return; }
    await saveExpenses(expenses.filter((e) => e.id !== req.params.id));
    res.json({ data: { deleted: true, id: req.params.id } });
  } catch (err) { next(err); }
});
