import { randomUUID } from 'node:crypto';
import { existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { Router, type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { lineUpdateSchema, type DocumentSummary, type LedgerDocument } from '@pdf-ledger/shared';
import { loadDocuments, loadSettings, saveDocuments, uploadsDir } from '../lib/store.js';
import { ensurePrivateDir, writePrivateFile } from '../lib/file-perms.js';
import { validateRequest } from '../middleware/error-handler.js';
import { parsePdfWithLimits, PdfParseError } from '../services/pdf-parse.js';
import { parseStatement, evaluateLine } from '../services/statement-parser.js';
import { buildJournalCsv } from '../services/journal-csv.js';

export const documentsRouter = Router();

const MAX_CONCURRENT_PARSE = 2;
let activeParses = 0;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function summarize(doc: LedgerDocument): DocumentSummary {
  return {
    id: doc.id,
    fileName: doc.fileName,
    uploadedAt: doc.uploadedAt,
    pageCount: doc.pageCount,
    status: doc.status,
    formatName: doc.formatName,
    lineCount: doc.lines.length,
    needsCheckCount: doc.lines.filter((line) => line.needsCheck).length,
  };
}

function findDocument(id: string): LedgerDocument | undefined {
  return loadDocuments().find((doc) => doc.id === id);
}

documentsRouter.get('/', (_req, res) => {
  const docs = [...loadDocuments()].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  res.json({ data: docs.map(summarize) });
});

documentsRouter.post('/', upload.single('file'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: { code: 'NO_FILE', message: 'PDFファイルを選んでください' } });
      return;
    }
    // The file name and the declared type are not trusted: the content
    // itself must start with the PDF signature.
    if (!file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
      res.status(400).json({ error: { code: 'NOT_PDF', message: 'PDFファイルではありませんでした' } });
      return;
    }
    if (activeParses >= MAX_CONCURRENT_PARSE) {
      res.status(429).json({ error: { code: 'BUSY', message: 'PDFの読み取りが混み合っています。少し待ってから再試行してください' } });
      return;
    }
    activeParses += 1;
    const id = randomUUID();
    const storedFile = `${id}.pdf`;
    const storedPath = join(uploadsDir, storedFile);
    try {
      // 保存するファイルは権限 0600 を明示する（置き場のフォルダは 0700）。
      ensurePrivateDir(uploadsDir);
      writePrivateFile(storedPath, file.buffer);

      const extracted = await parsePdfWithLimits(new Uint8Array(file.buffer));
      const settings = loadSettings();
      // A scanned-image PDF has no text layer. Report that plainly instead
      // of inventing rows.
      const hasText = extracted.totalChars >= 20;
      const parsed = hasText ? parseStatement(extracted.pages, settings) : { lines: [], formatName: null };
      const doc: LedgerDocument = {
        id,
        fileName: file.originalname,
        uploadedAt: new Date().toISOString(),
        pageCount: extracted.pageCount,
        status: hasText ? 'parsed' : 'no-text',
        formatName: parsed.formatName,
        storedFile,
        lines: parsed.lines,
      };
      const documents = loadDocuments();
      documents.push(doc);
      saveDocuments(documents);
      res.status(201).json({ data: doc });
    } catch (err) {
      // 解析に失敗したアップロードファイルは残さない。
      if (existsSync(storedPath)) {
        try { unlinkSync(storedPath); } catch (unlinkErr) { console.error('[documents] failed to remove failed upload:', unlinkErr); }
      }
      if (err instanceof PdfParseError) {
        res.status(err.status).json({ error: { code: err.code, message: err.message } });
        return;
      }
      throw err;
    } finally {
      activeParses -= 1;
    }
  } catch (err) {
    next(err);
  }
});

documentsRouter.get('/:id', (req, res) => {
  const doc = findDocument(req.params.id);
  if (!doc) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'そのPDFは登録されていません' } });
    return;
  }
  res.json({ data: doc });
});

documentsRouter.patch('/:id/lines/:lineId', validateRequest(lineUpdateSchema), (req, res) => {
  const documents = loadDocuments();
  const doc = documents.find((d) => d.id === req.params.id);
  if (!doc) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'そのPDFは登録されていません' } });
    return;
  }
  const line = doc.lines.find((l) => l.id === req.params.lineId);
  if (!line) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'その明細行は見つかりませんでした' } });
    return;
  }
  const update = req.body as {
    date?: string | null; description?: string;
    withdrawal?: number | null; deposit?: number | null; account?: string | null;
  };
  if (update.date !== undefined) line.date = update.date;
  if (update.description !== undefined) line.description = update.description;
  if (update.withdrawal !== undefined) line.withdrawal = update.withdrawal;
  if (update.deposit !== undefined) line.deposit = update.deposit;
  if (update.account !== undefined) {
    line.account = update.account;
    // A hand-picked account is not a keyword proposal anymore.
    if (update.account) line.matchedKeyword = null;
  }
  const evaluated = evaluateLine(line, loadSettings());
  Object.assign(line, evaluated);
  saveDocuments(documents);
  res.json({ data: doc });
});

documentsRouter.delete('/:id', (req, res) => {
  const documents = loadDocuments();
  const index = documents.findIndex((d) => d.id === req.params.id);
  if (index < 0) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'そのPDFは登録されていません' } });
    return;
  }
  const [removed] = documents.splice(index, 1);
  saveDocuments(documents);
  const storedPath = join(uploadsDir, removed.storedFile);
  if (existsSync(storedPath)) {
    try { unlinkSync(storedPath); } catch (err) { console.error('[documents] failed to delete uploaded file:', err); }
  }
  res.json({ data: { ok: true } });
});

documentsRouter.get('/:id/journal.csv', (req, res) => {
  const doc = findDocument(req.params.id);
  if (!doc) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'そのPDFは登録されていません' } });
    return;
  }
  const { csv } = buildJournalCsv(doc, loadSettings());
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="journal-${doc.id}.csv"`);
  res.send(csv);
});
