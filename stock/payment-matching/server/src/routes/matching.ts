import { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import {
  CreateNameMappingSchema, ImportCsvSchema, NORMALIZATION_RULES,
  type BankEntry, type Receivable,
} from '@payment-matching/shared';
import { loadStore, resetStoreToSeed, saveStore } from '../lib/store.js';
import { csvCell } from '../lib/csv.js';
import { CsvRowLimitError, parseBankCsv, parseReceivablesCsv } from '../services/csv-import.js';
import { runMatching } from '../services/matcher.js';
import { normalizeName } from '../services/normalize.js';
import { validateRequest } from '../middleware/error-handler.js';

export const matchingRouter = Router();

matchingRouter.get('/data', (_req: Request, res: Response) => {
  res.json({ data: loadStore() });
});

// 初期化は取り消せない操作なので、明示的な確認フラグ（confirm: true）が
// 無いリクエストは断る。実行時は現在のデータを store.backup-<日時>.json に
// 残してから初期化する（store.ts の resetStoreToSeed）。
matchingRouter.post('/data/reset', (req: Request, res: Response) => {
  if ((req.body as { confirm?: unknown } | undefined)?.confirm !== true) {
    res.status(400).json({ error: { code: 'CONFIRMATION_REQUIRED', message: '初期化には確認（confirm: true）が必要です' } });
    return;
  }
  const seeded = resetStoreToSeed();
  if (!seeded) {
    res.status(500).json({ error: { code: 'NO_SEED', message: '見本データがありません' } });
    return;
  }
  res.json({ data: seeded });
});

matchingRouter.post('/import/bank', validateRequest(ImportCsvSchema), (req: Request, res: Response) => {
  const { csv } = req.body as { csv: string };
  let result;
  try {
    result = parseBankCsv(csv);
  } catch (err) {
    if (err instanceof CsvRowLimitError) {
      res.status(400).json({ error: { code: 'CSV_ROW_LIMIT', message: err.message } });
      return;
    }
    throw err;
  }
  const store = loadStore();
  store.bankEntries = result.entries;
  saveStore(store);
  res.json({ data: { imported: result.entries.length, skipped: result.skipped } });
});

matchingRouter.post('/import/receivables', validateRequest(ImportCsvSchema), (req: Request, res: Response) => {
  const { csv } = req.body as { csv: string };
  let result;
  try {
    result = parseReceivablesCsv(csv);
  } catch (err) {
    if (err instanceof CsvRowLimitError) {
      res.status(400).json({ error: { code: 'CSV_ROW_LIMIT', message: err.message } });
      return;
    }
    throw err;
  }
  const store = loadStore();
  store.receivables = result.receivables;
  saveStore(store);
  res.json({ data: { imported: result.receivables.length, skipped: result.skipped } });
});

matchingRouter.get('/matching/run', (_req: Request, res: Response) => {
  const store = loadStore();
  res.json({ data: runMatching(store.bankEntries, store.receivables, store.mappings) });
});

matchingRouter.get('/matching/rules', (_req: Request, res: Response) => {
  res.json({ data: NORMALIZATION_RULES });
});

matchingRouter.post('/mappings', validateRequest(CreateNameMappingSchema), (req: Request, res: Response) => {
  const input = req.body as { bankName: string; clientName: string };
  const store = loadStore();
  const key = normalizeName(input.bankName);
  const existing = store.mappings.find((m) => normalizeName(m.bankName) === key);
  if (existing) {
    existing.clientName = input.clientName;
    saveStore(store);
    res.json({ data: existing });
    return;
  }
  const mapping = { id: randomUUID(), bankName: input.bankName, clientName: input.clientName };
  store.mappings.push(mapping);
  saveStore(store);
  res.status(201).json({ data: mapping });
});

matchingRouter.delete('/mappings/:id', (req: Request, res: Response) => {
  const store = loadStore();
  const before = store.mappings.length;
  store.mappings = store.mappings.filter((m) => m.id !== req.params.id);
  if (store.mappings.length === before) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
    return;
  }
  saveStore(store);
  res.json({ data: { deleted: true } });
});

function yenList(entries: BankEntry[]): string {
  return entries.map((e) => `${e.date} ${e.name} ${e.amount}`).join(' / ');
}

function sendCsv(res: Response, filename: string, header: string[], rows: string[][]): void {
  const lines = [header, ...rows].map((cols) => cols.map(csvCell).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
}

// 結果のCSV出力。kind は matched（消込済み）/ unpaid（未消込）/ review（要確認）。
matchingRouter.get('/export/csv', (req: Request, res: Response) => {
  const kind = typeof req.query.kind === 'string' ? req.query.kind : 'matched';
  const store = loadStore();
  const result = runMatching(store.bankEntries, store.receivables, store.mappings);
  const receivableById = new Map(store.receivables.map((r) => [r.id, r]));
  const entryById = new Map(store.bankEntries.map((e) => [e.id, e]));

  if (kind === 'matched' || kind === 'unpaid') {
    const rows: string[][] = [];
    for (const m of result.receivables) {
      if (m.status !== kind) continue;
      const r = receivableById.get(m.receivableId) as Receivable;
      const used = m.bankEntryIds
        .map((id) => entryById.get(id))
        .filter((e): e is BankEntry => Boolean(e));
      rows.push([
        r.clientName, String(r.amount), r.dueDate, r.invoiceNumber ?? '',
        kind === 'matched' ? yenList(used) : '',
        m.viaMapping ? '名寄せ対応表' : '',
      ]);
    }
    sendCsv(res, `payment-matching-${kind}.csv`,
      ['取引先', '請求金額', '支払期限', '請求番号', '入金（日付 名義 金額）', '備考'], rows);
    return;
  }
  if (kind === 'review') {
    const rows: string[][] = [];
    for (const m of result.receivables) {
      if (m.status !== 'review') continue;
      const r = receivableById.get(m.receivableId) as Receivable;
      rows.push(['請求', r.clientName, String(r.amount), r.dueDate, m.reason ?? '',
        m.difference !== undefined ? String(m.difference) : '']);
    }
    for (const em of result.bankEntries) {
      if (em.status !== 'review') continue;
      const e = entryById.get(em.bankEntryId) as BankEntry;
      rows.push(['入金', e.name, String(e.amount), e.date, em.reason ?? '', '']);
    }
    sendCsv(res, 'payment-matching-review.csv',
      ['対象', '名前', '金額', '日付', '理由', '差額'], rows);
    return;
  }
  res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid input' } });
});
