import { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import {
  CreateQuoteSchema, RespondQuoteSchema, UpdateQuoteSchema,
  type Quote, type RespondQuoteInput,
} from '@quote-maker/shared';
import { loadProfile, loadQuotes, saveQuotes } from '../lib/store.js';
import { csvCell } from '../lib/csv.js';
import { calculateMoney } from '../services/money-calculator.js';
import { summarizeMonthly } from '../services/monthly-summary.js';
import { analyzeQuote } from '../services/intelligence/quote-analyzer.js';
import { detectGaps } from '../services/intelligence/gap-detector.js';
import { formatInvoiceCsv } from '../services/intelligence/invoice-csv-formatter.js';
import { validateRequest } from '../middleware/error-handler.js';

export const quotesRouter = Router();

function enrich(quote: Quote) {
  const money = calculateMoney(quote.lines);
  const analysis = analyzeQuote(quote);
  return { ...quote, money, analysis, gaps: detectGaps(quote, loadProfile()) };
}

function find(id: string): { quotes: Quote[]; index: number } {
  const quotes = loadQuotes();
  return { quotes, index: quotes.findIndex((q) => q.id === id) };
}

function notFound(res: Response): void {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Quote not found' } });
}

quotesRouter.get('/', (_req: Request, res: Response) => {
  res.json({ data: loadQuotes().map(enrich) });
});

quotesRouter.post('/', validateRequest(CreateQuoteSchema), (req: Request, res: Response) => {
  const now = new Date().toISOString();
  const quote = {
    ...(req.body as Record<string, unknown>), id: randomUUID(), status: 'DRAFT', createdAt: now, updatedAt: now,
  } as unknown as Quote;
  const quotes = loadQuotes();
  quotes.push(quote);
  saveQuotes(quotes);
  res.status(201).json({ data: enrich(quote) });
});

quotesRouter.get('/summary/monthly', (req: Request, res: Response) => {
  const month = typeof req.query.month === 'string' ? req.query.month : new Date().toISOString().slice(0, 7);
  res.json({ data: summarizeMonthly(loadQuotes(), month) });
});

quotesRouter.get('/export/csv', (_req: Request, res: Response) => {
  const rows = [['発行日', '有効期限', '取引先', 'タイトル', '税抜金額', '消費税', '税込金額', '状態'].join(',')];
  for (const q of loadQuotes()) {
    const money = calculateMoney(q.lines);
    const a = analyzeQuote(q);
    rows.push([q.issueDate, q.validUntil ?? '', q.clientName, q.title, money.subtotal, money.taxTotal, money.total, a.status].map(csvCell).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="quotes.csv"');
  res.send(`\uFEFF${rows.join('\n')}\n`);
});

quotesRouter.get('/:id', (req: Request, res: Response) => {
  const { quotes, index } = find(req.params.id);
  if (index < 0) { notFound(res); return; }
  res.json({ data: enrich(quotes[index]) });
});

quotesRouter.put('/:id', validateRequest(UpdateQuoteSchema), (req: Request, res: Response) => {
  const { quotes, index } = find(req.params.id);
  if (index < 0) { notFound(res); return; }
  quotes[index] = { ...quotes[index], ...(req.body as Record<string, unknown>), updatedAt: new Date().toISOString() } as Quote;
  saveQuotes(quotes);
  res.json({ data: enrich(quotes[index]) });
});

quotesRouter.delete('/:id', (req: Request, res: Response) => {
  const { quotes, index } = find(req.params.id);
  if (index < 0) { notFound(res); return; }
  const [removed] = quotes.splice(index, 1);
  saveQuotes(quotes);
  res.json({ data: { id: removed.id, deleted: true } });
});

quotesRouter.post('/:id/send', (req: Request, res: Response) => {
  const { quotes, index } = find(req.params.id);
  if (index < 0) { notFound(res); return; }
  if (quotes[index].status === 'DRAFT') {
    quotes[index].status = 'SENT';
    quotes[index].sentAt = new Date().toISOString().slice(0, 10);
    quotes[index].updatedAt = new Date().toISOString();
    saveQuotes(quotes);
  }
  res.json({ data: enrich(quotes[index]) });
});

quotesRouter.post('/:id/respond', validateRequest(RespondQuoteSchema), (req: Request, res: Response) => {
  const { quotes, index } = find(req.params.id);
  if (index < 0) { notFound(res); return; }
  const quote = quotes[index];
  if (quote.status === 'ACCEPTED' || quote.status === 'DECLINED') {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'この見積は回答済みです' } });
    return;
  }
  const body = req.body as RespondQuoteInput;
  quote.status = body.decision;
  quote.updatedAt = new Date().toISOString();
  saveQuotes(quotes);
  res.json({ data: enrich(quote) });
});

// Invoice-ready CSV: only for ACCEPTED quotes, so an unconfirmed quote can
// never flow into billing by mistake.
quotesRouter.get('/:id/export/invoice-csv', (req: Request, res: Response) => {
  const { quotes, index } = find(req.params.id);
  if (index < 0) { notFound(res); return; }
  const quote = quotes[index];
  if (analyzeQuote(quote).status !== 'ACCEPTED') {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '承諾された見積だけが請求用CSVを出力できます' } });
    return;
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="quote-for-invoice.csv"');
  res.send(formatInvoiceCsv(quote, loadProfile()));
});
