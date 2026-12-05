import { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import {
  CreateInvoiceSchema, CreatePaymentSchema, SendFollowUpSchema, UpdateInvoiceSchema,
  type FollowUpFormat, type FollowUpStage, type Invoice, type SendFollowUpInput,
} from '@invoice-tailor/shared';
import { loadInvoices, saveInvoices } from '../lib/store.js';
import { loadFullSmtpSettings } from './settings.js';
import { csvCell } from '../lib/csv.js';
import { isEmailAddress, isSmtpConfigured, sendMail } from '../services/mail-sender.js';
import { sendFollowUpWithLock } from '../services/follow-up-send.js';
import { calculateMoney } from '../services/money-calculator.js';
import { analyzeInvoice } from '../services/intelligence/invoice-analyzer.js';
import { detectGaps } from '../services/intelligence/gap-detector.js';
import { ALL_STAGES, formatFollowUp } from '../services/intelligence/platform-formatter.js';
import { validateRequest } from '../middleware/error-handler.js';

export const invoicesRouter = Router();

function enrich(invoice: Invoice) {
  const money = calculateMoney(invoice.lines);
  const analysis = analyzeInvoice(invoice);
  return { ...invoice, money, analysis, gaps: detectGaps(invoice) };
}

function find(id: string): { invoices: Invoice[]; index: number } {
  const invoices = loadInvoices();
  return { invoices, index: invoices.findIndex((i) => i.id === id) };
}

invoicesRouter.get('/', (_req: Request, res: Response) => {
  res.json({ data: loadInvoices().map(enrich) });
});

invoicesRouter.post('/', validateRequest(CreateInvoiceSchema), (req: Request, res: Response) => {
  const now = new Date().toISOString();
  const invoice = {
    ...(req.body as Record<string, unknown>), id: randomUUID(), payments: [], sendHistory: [], createdAt: now, updatedAt: now,
  } as unknown as Invoice;
  const invoices = loadInvoices();
  invoices.push(invoice);
  saveInvoices(invoices);
  res.status(201).json({ data: enrich(invoice) });
});

invoicesRouter.get('/summary/monthly', (req: Request, res: Response) => {
  const month = typeof req.query.month === 'string' ? req.query.month : new Date().toISOString().slice(0, 7);
  const target = loadInvoices().filter((i) => i.issueDate.startsWith(month));
  let issuedTotal = 0; let paidTotal = 0; let taxTotal = 0;
  for (const inv of target) {
    const money = calculateMoney(inv.lines);
    issuedTotal += money.total;
    taxTotal += money.taxTotal;
    paidTotal += Math.min(money.total, inv.payments.reduce((s, p) => s + p.amount, 0));
  }
  res.json({ data: { month, count: target.length, issuedTotal, paidTotal, unpaidTotal: issuedTotal - paidTotal, taxTotal } });
});

invoicesRouter.get('/export/csv', (_req: Request, res: Response) => {
  const rows = [['発行日', '支払期限', '取引先', '税抜金額', '消費税', '税込金額', '入金済み', '未収金額', '状態'].join(',')];
  for (const inv of loadInvoices()) {
    const money = calculateMoney(inv.lines);
    const a = analyzeInvoice(inv);
    rows.push([inv.issueDate, inv.dueDate ?? '', inv.clientName, money.subtotal, money.taxTotal, money.total, a.paid, a.unpaid, a.status].map(csvCell).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="invoices.csv"');
  res.send(`\uFEFF${rows.join('\n')}\n`);
});

invoicesRouter.get('/:id', (req: Request, res: Response) => {
  const { invoices, index } = find(req.params.id);
  if (index < 0) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Invoice not found' } }); return; }
  res.json({ data: enrich(invoices[index]) });
});

invoicesRouter.put('/:id', validateRequest(UpdateInvoiceSchema), (req: Request, res: Response) => {
  const { invoices, index } = find(req.params.id);
  if (index < 0) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Invoice not found' } }); return; }
  invoices[index] = { ...invoices[index], ...(req.body as Record<string, unknown>), updatedAt: new Date().toISOString() } as Invoice;
  saveInvoices(invoices);
  res.json({ data: enrich(invoices[index]) });
});

invoicesRouter.delete('/:id', (req: Request, res: Response) => {
  const { invoices, index } = find(req.params.id);
  if (index < 0) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Invoice not found' } }); return; }
  const [removed] = invoices.splice(index, 1);
  saveInvoices(invoices);
  res.json({ data: { id: removed.id, deleted: true } });
});

invoicesRouter.post('/:id/payments', validateRequest(CreatePaymentSchema), (req: Request, res: Response) => {
  const { invoices, index } = find(req.params.id);
  if (index < 0) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Invoice not found' } }); return; }
  const body = req.body as { amount: number; paidAt?: string; note?: string };
  invoices[index].payments.push({
    id: randomUUID(), amount: body.amount,
    paidAt: body.paidAt ?? new Date().toISOString().slice(0, 10), note: body.note,
  });
  invoices[index].updatedAt = new Date().toISOString();
  saveInvoices(invoices);
  res.status(201).json({ data: enrich(invoices[index]) });
});

invoicesRouter.post('/:id/send', (req: Request, res: Response) => {
  const { invoices, index } = find(req.params.id);
  if (index < 0) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Invoice not found' } }); return; }
  invoices[index].sentAt = new Date().toISOString().slice(0, 10);
  invoices[index].updatedAt = new Date().toISOString();
  saveInvoices(invoices);
  res.json({ data: enrich(invoices[index]) });
});

invoicesRouter.post('/:id/follow-up/send', validateRequest(SendFollowUpSchema), async (req: Request, res: Response) => {
  const { invoices, index } = find(req.params.id);
  if (index < 0) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Invoice not found' } }); return; }
  const invoice = invoices[index];
  const body = (req.body ?? {}) as SendFollowUpInput;

  const to = invoice.clientContact?.trim();
  if (!isEmailAddress(to)) {
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: '取引先の連絡先がメールアドレスではありません。メールアドレスを登録してから送信してください' },
    });
    return;
  }

  const settings = loadFullSmtpSettings();
  if (!isSmtpConfigured(settings)) {
    res.status(400).json({
      error: { code: 'SMTP_NOT_CONFIGURED', message: 'メール送信設定（SMTP）が未設定です。設定欄でSMTP情報を保存してから送信してください' },
    });
    return;
  }

  // The send itself (with its duplicate-send lock) lives in the service:
  // the lock entry is saved before the mail goes out, so concurrent sends
  // of the same stage to the same address cannot both go through.
  const result = await sendFollowUpWithLock({
    store: { loadInvoices, saveInvoices },
    sendMail,
    invoiceId: invoice.id,
    settings,
    to: to as string,
    stage: body.stage,
    resend: body.resend,
  });
  if (result.kind === 'not-found') {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Invoice not found' } });
    return;
  }
  if (result.kind === 'already-sent') {
    res.status(409).json({
      error: { code: 'ALREADY_SENT', message: 'この段階のフォローは送信済みです。再送する場合は再送指定を付けてください' },
    });
    return;
  }
  if (result.kind === 'in-progress') {
    res.status(409).json({
      error: { code: 'SEND_IN_PROGRESS', message: 'この段階のフォローは送信処理中です。完了してから再度お試しください' },
    });
    return;
  }
  if (result.kind === 'send-failed') {
    console.error('[mail] send failed:', result.error);
    res.status(502).json({
      error: { code: 'SMTP_SEND_FAILED', message: 'メール送信に失敗しました。SMTP設定と接続を確認してください' },
    });
    return;
  }
  res.status(201).json({ data: enrich(result.invoice) });
});

invoicesRouter.get('/:id/follow-up', (req: Request, res: Response) => {
  const { invoices, index } = find(req.params.id);
  if (index < 0) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Invoice not found' } }); return; }
  const format: FollowUpFormat = req.query.format === 'line' ? 'line' : 'email';
  const stageParam = typeof req.query.stage === 'string' ? req.query.stage : undefined;
  const stage = ALL_STAGES.includes(stageParam as FollowUpStage) ? (stageParam as FollowUpStage) : undefined;
  res.json({ data: formatFollowUp(invoices[index], format, stage) });
});
