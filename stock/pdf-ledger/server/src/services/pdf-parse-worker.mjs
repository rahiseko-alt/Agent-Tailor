// PDF解析専用のワーカースレッド。メインスレッドからは pdf-parse.ts が
// 起動する。悪意のあるPDFや極端に複雑なPDFでCPUを回し続けても、メイン
// スレッド側のタイマーでこのワーカーごと終了できるようにするための隔離。
// 制限（ページ数・テキスト量・メモリ使用量）はここでも数え、上限を
// 超えた時点でやめる。メモリはページごとに使用量を見て、上限
// （limits.maxMemoryMb）に達したら PDF_MEMORY_LIMIT で返す。ハードな
// 上限はメインスレッド側の resourceLimits が別に効いている。
//
// このファイルはビルド時に dist/services/ へそのまま写される
// （server/package.json の build スクリプト）。
import { parentPort, workerData } from 'node:worker_threads';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const { buffer, limits } = workerData;

let finished = false;
function succeed(extracted) {
  if (finished) return;
  finished = true;
  parentPort.postMessage({ ok: true, extracted });
}
function fail(code, message) {
  if (finished) return;
  finished = true;
  parentPort.postMessage({ ok: false, code, message });
}

try {
  const doc = await getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
  }).promise;

  if (doc.numPages > limits.maxPages) {
    fail('PDF_TOO_MANY_PAGES', `ページ数が上限（${limits.maxPages}ページ）を超えています`);
    await doc.destroy();
  } else {
    const pages = [];
    let totalChars = 0;
    let totalBytes = 0;
    let tooLarge = false;
    let memoryExceeded = false;
    const memoryLimitBytes = limits.maxMemoryMb * 1024 * 1024;
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      if (process.memoryUsage().heapUsed > memoryLimitBytes) {
        memoryExceeded = true;
        break;
      }
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      const items = [];
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const text = item.str.trim();
        if (!text) continue;
        totalChars += text.length;
        totalBytes += Buffer.byteLength(text, 'utf-8');
        if (totalBytes > limits.maxTextBytes) {
          tooLarge = true;
          break;
        }
        items.push({ str: text, x: item.transform[4], y: item.transform[5] });
      }
      if (tooLarge) break;
      pages.push({ pageNumber, items });
    }
    if (memoryExceeded) {
      fail('PDF_MEMORY_LIMIT', `PDFの解析がメモリ上限（${limits.maxMemoryMb}MB）に達しました`);
    } else if (tooLarge) {
      fail('PDF_TEXT_TOO_LARGE', '取り出したテキスト量が上限を超えています');
    } else {
      succeed({ pageCount: doc.numPages, pages, totalChars });
    }
    await doc.destroy();
  }
} catch {
  fail('PDF_PARSE_FAILED', 'PDFを読み取れませんでした');
}
