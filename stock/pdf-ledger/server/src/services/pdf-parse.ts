import { Worker } from 'node:worker_threads';
import type { ExtractedPdf } from './pdf-text.js';

// PDF解析の制限値。外部から取得するファイルを処理するため、時間・
// ページ数・テキスト量・ワーカーのメモリに上限を設け、上限を超えたら
// 「要確認」ではなく明確なエラーとして返す。制限値はここ1か所にまとめる。
export interface PdfLimits {
  timeoutMs: number;
  maxPages: number;
  maxTextBytes: number;
  // 解析ワーカー（worker_threads）のメモリ上限（MB）。Worker の
  // resourceLimits に渡すハード上限で、ワーカー側でも使用量を見て
  // 上限に達したら PDF_MEMORY_LIMIT で返す。
  maxMemoryMb: number;
}

export const PDF_LIMITS: PdfLimits = {
  timeoutMs: 30_000,
  maxPages: 200,
  maxTextBytes: 5 * 1024 * 1024,
  maxMemoryMb: 256,
};

export class PdfParseError extends Error {
  code: string;
  status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const STATUS_BY_CODE: Record<string, number> = {
  PDF_TOO_MANY_PAGES: 413,
  PDF_TEXT_TOO_LARGE: 413,
  PDF_MEMORY_LIMIT: 413,
  PDF_TIMEOUT: 408,
  PDF_PARSE_FAILED: 400,
};

function memoryLimitError(limits: PdfLimits): PdfParseError {
  return new PdfParseError(
    'PDF_MEMORY_LIMIT',
    STATUS_BY_CODE.PDF_MEMORY_LIMIT,
    `PDFの解析がメモリ上限（${limits.maxMemoryMb}MB）に達しました`,
  );
}

// 解析はワーカースレッドで実行する。制限時間を超えたらワーカーを終了
// させるので、CPUを回し続ける処理が残ることはない。
export function parsePdfWithLimits(
  data: Uint8Array,
  limits: PdfLimits = PDF_LIMITS,
): Promise<ExtractedPdf> {
  return new Promise((resolvePromise, reject) => {
    const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    const worker = new Worker(new URL('./pdf-parse-worker.mjs', import.meta.url), {
      workerData: { buffer, limits },
      // ワーカー自体のメモリ上限。展開データの大きいPDFでメモリを
      // 使い切る前に、ワーカーごと止められるようにする。
      resourceLimits: {
        maxOldGenerationSizeMb: limits.maxMemoryMb,
        maxYoungGenerationSizeMb: Math.max(16, Math.floor(limits.maxMemoryMb / 4)),
      },
    });
    let settled = false;
    let gotMessage = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      fn();
    };
    const timer = setTimeout(() => {
      finish(() => reject(new PdfParseError(
        'PDF_TIMEOUT',
        STATUS_BY_CODE.PDF_TIMEOUT,
        `PDFの解析が制限時間（${Math.round(limits.timeoutMs / 1000)}秒）を超えました`,
      )));
    }, limits.timeoutMs);
    timer.unref();

    worker.once('message', (msg: { ok: boolean; extracted?: ExtractedPdf; code?: string; message?: string }) => {
      gotMessage = true;
      if (msg.ok && msg.extracted) {
        const extracted = msg.extracted;
        finish(() => resolvePromise(extracted));
      } else {
        const code = msg.code ?? 'PDF_PARSE_FAILED';
        finish(() => reject(new PdfParseError(
          code,
          STATUS_BY_CODE[code] ?? 400,
          msg.message ?? 'PDFを読み取れませんでした',
        )));
      }
    });
    worker.once('error', (err) => {
      // メモリ上限でワーカーが落とされた場合は、通常の解析失敗と
      // 区別してメモリ上限のエラーとして返す。
      const message = `${(err as NodeJS.ErrnoException)?.code ?? ''} ${err?.message ?? ''}`;
      if (/out of memory|heap|memory limit|ERR_WORKER_OUT_OF_MEMORY/i.test(message)) {
        finish(() => reject(memoryLimitError(limits)));
        return;
      }
      finish(() => reject(new PdfParseError(
        'PDF_PARSE_FAILED',
        STATUS_BY_CODE.PDF_PARSE_FAILED,
        'PDFを読み取れませんでした',
      )));
    });
    worker.once('exit', (exitCode) => {
      if (exitCode !== 0 && !gotMessage) {
        // 結果を返す前にワーカーが終わった場合は、通常の解析失敗
        // （ワーカー側で捕捉して結果を返す）ではない。resourceLimits の
        // メモリ上限で落とされたものとして扱う。
        finish(() => reject(memoryLimitError(limits)));
      }
    });
  });
}
