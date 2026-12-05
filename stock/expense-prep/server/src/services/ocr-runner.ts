import { execFile } from 'node:child_process';
import path from 'node:path';

export class OcrNotConfiguredError extends Error {
  constructor() {
    super('OCRが未設定です');
    this.name = 'OcrNotConfiguredError';
  }
}

export class OcrBusyError extends Error {
  constructor() {
    super('読み取り中です。終わってからもう一度お試しください');
    this.name = 'OcrBusyError';
  }
}

// OCRは重い処理なので、同時に走らせるのは最大1件まで。
let ocrRunning = false;

export function isOcrConfigured(): boolean {
  return Boolean(process.env.EXPENSE_OCR_DIR);
}

/**
 * 手書き日本語OCR（YomiToku）を子プロセスで実行し、認識テキストだけを返す。
 * OCR本体は別途導入が必要で、置き場所は環境変数 EXPENSE_OCR_DIR で指定する。
 * 未設定のまま実行したら、その旨を明確なエラーで返す。
 */
export function runOcr(imagePath: string): Promise<string> {
  const ocrDir = process.env.EXPENSE_OCR_DIR;
  if (!ocrDir) return Promise.reject(new OcrNotConfiguredError());
  if (ocrRunning) return Promise.reject(new OcrBusyError());
  ocrRunning = true;
  return new Promise((resolve, reject) => {
    execFile(
      path.join(ocrDir, '.venv', 'bin', 'python'),
      ['ocr.py', imagePath],
      {
        cwd: ocrDir,
        env: { ...process.env, TMPDIR: path.join(ocrDir, '.tmp') },
        maxBuffer: 4 * 1024 * 1024,
        timeout: 240_000,
      },
      (err, stdout) => {
        ocrRunning = false;
        if (err) {
          reject(new Error(`OCRの実行に失敗しました: ${err.message}`));
          return;
        }
        resolve(stdout.trim());
      },
    );
  });
}
