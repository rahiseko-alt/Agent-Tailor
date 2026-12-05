import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import PDFDocument from 'pdfkit';
import { parsePdfWithLimits, PdfParseError, PDF_LIMITS } from './pdf-parse.js';

const here = dirname(fileURLToPath(import.meta.url));
const samplePath = join(here, '../../../samples/sample-statement.pdf');

function makePdf(pages: number, textPerPage: string): Promise<Buffer> {
  return new Promise((resolvePromise, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolvePromise(Buffer.concat(chunks)));
    doc.on('error', reject);
    for (let i = 0; i < pages; i += 1) {
      if (i > 0) doc.addPage();
      doc.fontSize(12).text(textPerPage, 48, 48, { lineBreak: false });
    }
    doc.end();
  });
}

describe('parsePdfWithLimits', () => {
  it('parses the bundled sample PDF within the default limits', async () => {
    const data = new Uint8Array(readFileSync(samplePath));
    const extracted = await parsePdfWithLimits(data);
    expect(extracted.pageCount).toBe(1);
    expect(extracted.totalChars).toBeGreaterThan(100);
  });

  it('rejects a PDF whose page count exceeds the limit', async () => {
    const data = await makePdf(5, 'page');
    const err = await parsePdfWithLimits(new Uint8Array(data), {
      ...PDF_LIMITS, maxPages: 3,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PdfParseError);
    expect((err as PdfParseError).code).toBe('PDF_TOO_MANY_PAGES');
    expect((err as PdfParseError).status).toBe(413);
  });

  it('rejects a PDF whose extracted text exceeds the size limit', async () => {
    // 1行はページ幅で切れてしまうため、行ごとに描いて文字量を作る。
    const data = await new Promise<Buffer>((resolvePromise, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 48 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolvePromise(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.fontSize(12);
      for (let i = 0; i < 20; i += 1) {
        doc.text('a'.repeat(70), 48, 48 + i * 16, { lineBreak: false });
      }
      doc.end();
    });
    const err = await parsePdfWithLimits(new Uint8Array(data), {
      ...PDF_LIMITS, maxTextBytes: 100,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PdfParseError);
    expect((err as PdfParseError).code).toBe('PDF_TEXT_TOO_LARGE');
  });

  it('rejects with a timeout error when parsing exceeds the time limit', async () => {
    const data = new Uint8Array(readFileSync(samplePath));
    const err = await parsePdfWithLimits(data, {
      ...PDF_LIMITS, timeoutMs: 1,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PdfParseError);
    expect((err as PdfParseError).code).toBe('PDF_TIMEOUT');
    expect((err as PdfParseError).status).toBe(408);
  });

  it('sets a default worker memory limit of 256MB in the central limits', () => {
    expect(PDF_LIMITS.maxMemoryMb).toBe(256);
  });

  it('rejects with a memory limit error when parsing exceeds the worker memory limit', async () => {
    // 見本PDFの解析に要る量より小さい上限を渡し、上限超過の経路を通す。
    // （極端に小さい値ではワーカー自体が起動できないため、起動できる
    // 範囲で小さい値を使う。）
    const data = new Uint8Array(readFileSync(samplePath));
    const err = await parsePdfWithLimits(data, {
      ...PDF_LIMITS, maxMemoryMb: 8,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PdfParseError);
    expect((err as PdfParseError).code).toBe('PDF_MEMORY_LIMIT');
    expect((err as PdfParseError).status).toBe(413);
  });

  it('rejects a corrupt PDF as a parse failure', async () => {
    const data = new TextEncoder().encode('%PDF-1.7 this is not a real pdf body at all');
    const err = await parsePdfWithLimits(data).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PdfParseError);
    expect((err as PdfParseError).code).toBe('PDF_PARSE_FAILED');
  });
});
