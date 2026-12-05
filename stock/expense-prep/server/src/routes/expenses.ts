import { randomUUID } from 'node:crypto';
import { mkdirSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import {
  CreateExpenseSchema,
  CsvImportSchema,
  UpdateExpenseSchema,
} from '@expense-tailor/shared';
import type { Expense } from '@expense-tailor/shared';
import { getDataDir, loadExpenses, saveExpenses, sortExpenses } from '../lib/store.js';
import { validateImageFile } from '../lib/image-format.js';
import { validateRequest } from '../middleware/validate-request.js';
import { analyzeExpense } from '../services/intelligence/analyze.js';
import { formatJournalCsv, formatJournalView } from '../services/intelligence/format.js';
import { detectAllGaps, detectGaps } from '../services/intelligence/gaps.js';
import { extractReceipt } from '../services/intelligence/receipt-extractor.js';
import { OcrBusyError, OcrNotConfiguredError, runOcr } from '../services/ocr-runner.js';
import { expenseRowKey, parseBankCsv } from '../services/csv-import.js';
import { runPipeline } from '../services/intelligence/pipeline.js';
import { synthesizeJournal } from '../services/intelligence/synthesize.js';
import { computeMonthlySummary, currentMonth } from '../services/monthly-summary.js';

export const expensesRouter = Router();

function buildExpense(input: {
  amount: number | null;
  category?: string;
  date: string | null;
  description: string;
  hasReceipt: boolean;
  ocrMissingFields?: string[];
  ocrText?: string | null;
  payee: string;
  paymentMethod: 'bank' | 'cash' | 'owner' | 'unset';
  receiptImage?: string | null;
}): Expense {
  const now = new Date().toISOString();
  const suggestion = input.category
    ? { category: input.category, matchedRule: null }
    : analyzeExpense({ description: input.description, payee: input.payee });
  return {
    amount: input.amount === null ? null : Math.floor(input.amount),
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
    receiptImage: input.receiptImage ?? null,
    updatedAt: now,
  };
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
    const target = month ? expenses.filter((e) => e.date !== null && e.date.startsWith(month)) : expenses;
    const journal = synthesizeJournal(sortExpenses(target));
    const hasReceiptById = new Map(target.map((e) => [e.id, e.hasReceipt]));
    res.json({ data: formatJournalView(journal, hasReceiptById) });
  } catch (err) { next(err); }
});

expensesRouter.get('/export/csv', async (req, res, next) => {
  try {
    const month = typeof req.query.month === 'string' && req.query.month ? req.query.month : undefined;
    const expenses = await loadExpenses();
    const target = month ? expenses.filter((e) => e.date !== null && e.date.startsWith(month)) : expenses;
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
    const expenses = await loadExpenses();
    const existingKeys = new Set(
      expenses
        .filter((e) => e.amount !== null && e.date !== null)
        .map((e) => expenseRowKey({ amount: e.amount as number, date: e.date as string, description: e.description })),
    );
    const parsed = parseBankCsv(String(req.body.csvText), existingKeys);
    const imported = parsed.rows.map((row) => buildExpense({
      amount: row.amount,
      date: row.date,
      description: row.description,
      hasReceipt: false,
      payee: row.payee,
      paymentMethod: row.paymentMethod,
    }));
    await saveExpenses([...expenses, ...imported]);
    res.status(201).json({
      data: { duplicateCount: parsed.duplicateCount, imported, skipped: parsed.skipped, warnings: parsed.warnings },
    });
  } catch (err) { next(err); }
});

const uploadDir = path.join(getDataDir(), 'uploads');
const photoUpload = multer({
  fileFilter: (_req, file, cb) => {
    // 受け付けるのは JPEG / PNG のみ。最終判定は保存後の実体検査で行う。
    if (file.mimetype === 'image/jpeg' || file.mimetype === 'image/png') cb(null, true);
    else cb(new Error('画像ファイル（JPEGまたはPNG）を選んでください'));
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

const uploadSingle = (req: Request, res: Response, next: NextFunction) => {
  photoUpload.single('photo')(req, res, (err: unknown) => {
    if (err) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '画像ファイルを選んでください（10MBまで）' } });
      return;
    }
    next();
  });
};

expensesRouter.post('/from-photo', uploadSingle, async (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '領収書の写真が送られていません' } });
      return;
    }
    const imagePath = req.file.path;
    // 実体のマジックバイトで形式を判定し、MIME・拡張子の申告と一致するか確認する。
    // 食い違うファイルは、保存した実体を消してから断る。
    const head = await fs.readFile(imagePath).then((buf) => buf.subarray(0, 8)).catch(() => Buffer.alloc(0));
    const validation = validateImageFile(head, req.file.mimetype, req.file.originalname);
    if (!validation.ok) {
      await fs.unlink(imagePath).catch(() => undefined);
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: validation.reason } });
      return;
    }
    let ocrText: string;
    try {
      ocrText = await runOcr(imagePath);
    } catch (err) {
      if (err instanceof OcrNotConfiguredError) {
        res.status(503).json({ error: { code: 'OCR_NOT_CONFIGURED', message: 'OCRが未設定です' } });
        return;
      }
      if (err instanceof OcrBusyError) {
        res.status(429).json({ error: { code: 'OCR_BUSY', message: '読み取り中です。終わってからもう一度お試しください' } });
        return;
      }
      throw err;
    }
    const extraction = extractReceipt(ocrText);
    // 読み取れなかった金額・日付は 0 や当日で埋めず、未入力（null）のまま「要確認」で登録する。
    // 原本画像は消さず、記録の receiptImage から参照できるように残す。
    const expense = buildExpense({
      amount: extraction.amount,
      date: extraction.date,
      description: extraction.description,
      hasReceipt: true,
      ocrMissingFields: extraction.missingFields,
      ocrText,
      payee: extraction.payee,
      paymentMethod: 'cash',
      receiptImage: `uploads/${path.basename(imagePath)}`,
    });
    const expenses = await loadExpenses();
    expenses.push(expense);
    await saveExpenses(expenses);
    res.status(201).json({ data: { expense, extraction, gaps: detectGaps(expense) } });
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
