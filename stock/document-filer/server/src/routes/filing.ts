import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CreateFilingRuleSchema, ExecuteRequestSchema, UpdateFilingRuleSchema,
} from '@document-filer/shared';
import { loadStore, resetStoreToSeed, saveStore } from '../lib/store.js';
import { csvCell } from '../lib/csv.js';
import { validateRequest } from '../middleware/error-handler.js';
import { buildPlan, ensureDataDirs, executePlan, inboxDir, listInboxFiles } from '../services/filer.js';
import { getLastRecovery } from '../services/recovery.js';

export const filingRouter = Router();

// 見本ファイルの置き場所（製品フォルダの samples/）。
const samplesDir = join(dirname(fileURLToPath(import.meta.url)), '../../../samples');

// 見本ファイルを受け取りフォルダへ補う。初期化で実書類を消すことは
// 決してしない: フォルダの中身は一切削除せず、同名のファイルが既に
// ある見本は上書きせずに飛ばす。
function placeSamples(): void {
  ensureDataDirs();
  if (!existsSync(samplesDir)) return;
  for (const entry of readdirSync(samplesDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const dest = join(inboxDir, entry.name);
    if (existsSync(dest)) continue;
    copyFileSync(join(samplesDir, entry.name), dest);
  }
}

filingRouter.get('/data', (_req, res) => {
  const store = loadStore();
  // 起動時の復旧で「要確認」になった分を、画面でも知らせる。
  const recoveryNotices = getLastRecovery()?.notices ?? [];
  res.json({
    data: {
      rules: store.rules, ledger: store.ledger, inboxFiles: listInboxFiles(), recoveryNotices,
    },
  });
});

// 初期化の対象は台帳と規則（store）だけ。受け取りフォルダ・保存フォルダ
// の中のファイルには一切触らない。
filingRouter.post('/data/reset', (_req, res) => {
  const seeded = resetStoreToSeed();
  if (!seeded) {
    res.status(500).json({ error: { code: 'NO_SEED', message: '見本データがありません' } });
    return;
  }
  placeSamples();
  res.json({ data: { rules: seeded.rules, ledger: seeded.ledger, inboxFiles: listInboxFiles() } });
});

filingRouter.get('/preview', (_req, res) => {
  const store = loadStore();
  res.json({ data: buildPlan(store.rules) });
});

filingRouter.post('/execute', validateRequest(ExecuteRequestSchema), (req, res) => {
  const store = loadStore();
  const { files } = req.body as { files: string[] };
  // ファイルの移動と台帳の保存は一体の処理にする。台帳の保存に失敗した
  // 場合は、executePlan 側で移動したファイルを元へ戻してエラーになる。
  const { result } = executePlan(store.rules, files, (entries) => {
    const fresh = loadStore();
    fresh.ledger = [...entries, ...fresh.ledger];
    saveStore(fresh);
  });
  res.json({ data: result });
});

filingRouter.post('/rules', validateRequest(CreateFilingRuleSchema), (req, res) => {
  const store = loadStore();
  const rule = { id: randomUUID(), ...(req.body as object) } as (typeof store.rules)[number];
  store.rules = [...store.rules, rule];
  saveStore(store);
  res.status(201).json({ data: rule });
});

filingRouter.put('/rules/:id', validateRequest(UpdateFilingRuleSchema), (req, res) => {
  const store = loadStore();
  const index = store.rules.findIndex((r) => r.id === req.params.id);
  if (index < 0) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: '規則が見つかりません' } });
    return;
  }
  const updated = { id: req.params.id, ...(req.body as object) } as (typeof store.rules)[number];
  store.rules = store.rules.map((r, i) => (i === index ? updated : r));
  saveStore(store);
  res.json({ data: updated });
});

filingRouter.delete('/rules/:id', (req, res) => {
  const store = loadStore();
  const before = store.rules.length;
  store.rules = store.rules.filter((r) => r.id !== req.params.id);
  if (store.rules.length === before) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: '規則が見つかりません' } });
    return;
  }
  saveStore(store);
  res.json({ data: { deleted: true } });
});

filingRouter.get('/ledger/csv', (_req, res) => {
  const store = loadStore();
  const lines = ['元の名前,新しい名前,仕分け先,日時'];
  for (const entry of store.ledger) {
    lines.push([
      csvCell(entry.originalName),
      csvCell(entry.newName),
      csvCell(entry.destination),
      csvCell(entry.executedAt),
    ].join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="ledger.csv"');
  res.send(`${lines.join('\n')}\n`);
});
