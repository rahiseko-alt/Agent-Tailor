import { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import {
  ConfirmSchema, CreateRecipientSchema, ImportCsvSchema, ResetSchema, SetFilesSchema,
  TemplateSchema, UpdateRecipientSchema, type Recipient,
} from '@bulk-personal-send/shared';
import { loadStore, resetStoreToSeed, saveStore } from '../lib/store.js';
import { csvCell } from '../lib/csv.js';
import { parseFilesCsv, parseRecipientsCsv } from '../services/csv-import.js';
import { buildPlan } from '../services/planner.js';
import { validateRequest } from '../middleware/error-handler.js';

export const sendRouter = Router();

sendRouter.get('/data', (_req: Request, res: Response) => {
  res.json({ data: loadStore() });
});

// 初期化は確認フラグ（confirm: true）が無いリクエストを断る。実行時は、
// 現在のデータが store.backup-<日時>.json に残ってから見本に戻る。
sendRouter.post('/data/reset', validateRequest(ResetSchema), (_req: Request, res: Response) => {
  const seeded = resetStoreToSeed();
  if (!seeded) {
    res.status(500).json({ error: { code: 'NO_SEED', message: '見本データがありません' } });
    return;
  }
  res.json({ data: seeded });
});

sendRouter.post('/import/recipients', validateRequest(ImportCsvSchema), (req: Request, res: Response) => {
  const { csv } = req.body as { csv: string };
  const result = parseRecipientsCsv(csv);
  const store = loadStore();
  store.recipients = result.recipients;
  saveStore(store);
  res.json({ data: { imported: result.recipients.length, skipped: result.skipped } });
});

sendRouter.post('/import/files', validateRequest(ImportCsvSchema), (req: Request, res: Response) => {
  const { csv } = req.body as { csv: string };
  const result = parseFilesCsv(csv);
  const store = loadStore();
  store.files = result.files;
  // ファイル一覧が変わると、以前の確認は当てにならないため全員分を戻す。
  store.recipients = store.recipients.map((r) => ({ ...r, confirmed: false }));
  saveStore(store);
  res.json({ data: { imported: result.files.length, skipped: result.skipped } });
});

sendRouter.post('/recipients', validateRequest(CreateRecipientSchema), (req: Request, res: Response) => {
  const input = req.body as Omit<Recipient, 'id' | 'confirmed'>;
  const store = loadStore();
  const recipient: Recipient = { ...input, id: randomUUID(), confirmed: false };
  store.recipients.push(recipient);
  saveStore(store);
  res.status(201).json({ data: recipient });
});

sendRouter.put('/recipients/:id', validateRequest(UpdateRecipientSchema), (req: Request, res: Response) => {
  const store = loadStore();
  const target = store.recipients.find((r) => r.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
    return;
  }
  const input = req.body as Partial<Omit<Recipient, 'id' | 'confirmed'>>;
  Object.assign(target, input);
  // 内容が変わったら確認はやり直しにする。
  target.confirmed = false;
  saveStore(store);
  res.json({ data: target });
});

sendRouter.delete('/recipients/:id', (req: Request, res: Response) => {
  const store = loadStore();
  const before = store.recipients.length;
  store.recipients = store.recipients.filter((r) => r.id !== req.params.id);
  if (store.recipients.length === before) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
    return;
  }
  saveStore(store);
  res.json({ data: { deleted: true } });
});

sendRouter.put('/files', validateRequest(SetFilesSchema), (req: Request, res: Response) => {
  const { files } = req.body as { files: string[] };
  const store = loadStore();
  store.files = [...new Set(files.map((f) => f.trim()).filter(Boolean))];
  store.recipients = store.recipients.map((r) => ({ ...r, confirmed: false }));
  saveStore(store);
  res.json({ data: store.files });
});

sendRouter.put('/template', validateRequest(TemplateSchema), (req: Request, res: Response) => {
  const store = loadStore();
  store.template = req.body as { subject: string; body: string };
  // 文面が変わったら確認はやり直しにする。
  store.recipients = store.recipients.map((r) => ({ ...r, confirmed: false }));
  saveStore(store);
  res.json({ data: store.template });
});

sendRouter.post('/recipients/:id/confirm', validateRequest(ConfirmSchema), (req: Request, res: Response) => {
  const { confirmed } = req.body as { confirmed: boolean };
  const store = loadStore();
  const target = store.recipients.find((r) => r.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
    return;
  }
  if (confirmed) {
    // 「要確認」の理由が残っている宛先は確認済みにできない。
    const plan = buildPlan(store.recipients, store.files, store.template);
    const row = plan.rows.find((p) => p.recipientId === target.id);
    if (row && !row.ready) {
      res.status(400).json({
        error: { code: 'NOT_READY', message: '要確認の理由が残っているため、確認済みにできません', details: row.issues },
      });
      return;
    }
  }
  target.confirmed = confirmed;
  saveStore(store);
  res.json({ data: target });
});

sendRouter.get('/plan', (_req: Request, res: Response) => {
  const store = loadStore();
  res.json({ data: buildPlan(store.recipients, store.files, store.template) });
});

function sendCsv(res: Response, filename: string, header: string[], rows: string[][]): void {
  const lines = [header, ...rows].map((cols) => cols.map(csvCell).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
}

// 送信チェックリストのCSV出力。実際に送信はせず、人が送る前に確かめるための表。
sendRouter.get('/export/checklist.csv', (_req: Request, res: Response) => {
  const store = loadStore();
  const plan = buildPlan(store.recipients, store.files, store.template);
  const rows = plan.rows.map((row) => [
    row.name,
    row.destination,
    row.fileName,
    row.subject,
    row.body,
    row.confirmed ? 'はい' : 'いいえ',
    row.ready ? '準備OK' : '要確認',
    row.issues.join(' / '),
  ]);
  sendCsv(res, 'bulk-personal-send-checklist.csv',
    ['宛先', '送り先', 'ファイル名', '件名', '文面', '確認済み', '状態', '要確認の理由'], rows);
});
