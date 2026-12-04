import { execFile } from 'node:child_process';
import path from 'node:path';

const OCR_DIR = process.env.OCR_SCRIPT_DIR ?? '/home/hatch/workspace/tools/handwriting-ocr';

/**
 * 既存装備の手書き日本語OCR（YomiToku）を子プロセスで実行し、認識テキストだけを返す。
 * 実行方法は TOOLS.md の handwriting-ocr 項目の通り。
 */
export function runOcr(imagePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      path.join(OCR_DIR, '.venv', 'bin', 'python'),
      ['ocr.py', imagePath],
      {
        cwd: OCR_DIR,
        env: { ...process.env, TMPDIR: path.join(OCR_DIR, '.tmp') },
        maxBuffer: 4 * 1024 * 1024,
        timeout: 240_000,
      },
      (err, stdout) => {
        if (err) {
          reject(new Error(`OCRの実行に失敗しました: ${err.message}`));
          return;
        }
        resolve(stdout.trim());
      },
    );
  });
}
